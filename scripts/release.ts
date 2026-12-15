import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { archiveIntegrity, publishedIntegrity } from "./releaseRegistry";
import { run } from "./run";

const dependencySchema = z.record(z.string(), z.string());
const manifestSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    private: z.boolean().optional(),
    description: z.string().optional(),
    dependencies: dependencySchema.optional(),
    devDependencies: dependencySchema.optional(),
    optionalDependencies: dependencySchema.optional(),
    peerDependencies: dependencySchema.optional(),
    scripts: z.record(z.string(), z.string()).optional(),
    files: z.array(z.string()).optional(),
    publishConfig: z
      .object({ tag: z.string().default("latest") })
      .passthrough()
      .optional(),
  })
  .passthrough();
const rootSchema = z.object({
  workspaces: z.object({
    catalog: z.record(z.string(), z.string()).optional(),
  }),
});
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
const root = resolve(import.meta.dir, "..");
const packagesDirectory = join(root, "packages");
const outputDirectory = join(root, ".release");
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    version: { type: "string" },
    package: { type: "string", multiple: true },
    publish: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
  },
});
if (values.publish && values.version !== undefined) {
  throw new Error(
    "Prepare the version with --version, land the release commit, then run with --publish.",
  );
}
const requestedVersion = versionSchema.optional().parse(values.version);
const selectedNames = new Set(values.package ?? []);

type Manifest = z.infer<typeof manifestSchema>;
type PackageEntry = {
  source: string;
  directoryName: string;
  manifest: Manifest;
  publishable: boolean;
};

async function readPackages(): Promise<PackageEntry[]> {
  const entries: PackageEntry[] = [];
  for (const directoryName of await readdir(packagesDirectory)) {
    const source = join(packagesDirectory, directoryName);
    const manifestPath = join(source, "package.json");
    if ((await Bun.file(manifestPath).exists()) === false) continue;
    const contents: unknown = await Bun.file(manifestPath).json();
    const manifest = manifestSchema.parse(contents);
    entries.push({
      source: source,
      directoryName: directoryName,
      manifest: manifest,
      publishable: manifest.private !== true,
    });
  }
  return entries;
}

function pathExists(path: string): boolean {
  return existsSync(path);
}

async function repositoryUrl(): Promise<string | undefined> {
  const process = Bun.spawn(["git", "remote", "get-url", "origin"], {
    cwd: root,
    stdout: "pipe",
    stderr: "ignore",
  });
  const output = await new Response(process.stdout).text();
  const status = await process.exited;
  if (status !== 0) return undefined;
  const remote = output.trim();
  if (remote.startsWith("git@github.com:")) {
    return `https://github.com/${remote.slice("git@github.com:".length)}`;
  }
  return remote.length === 0 ? undefined : remote;
}

const rootContents: unknown = await Bun.file(join(root, "package.json")).json();
const rootManifest = rootSchema.parse(rootContents);
const allPackages = await readPackages();
const workspaceVersions = new Map(
  allPackages.map(
    (entry) => [entry.manifest.name, entry.manifest.version] as const,
  ),
);
let packages = allPackages.filter((entry) => entry.publishable);
if (selectedNames.size !== 0) {
  packages = packages.filter(
    (entry) =>
      selectedNames.has(entry.manifest.name) ||
      selectedNames.has(entry.directoryName),
  );
  if (packages.length === 0)
    throw new Error("No publishable package matched --package.");
}
if (packages.length === 0) {
  console.log(
    "No publishable packages found. Private placeholders are skipped.",
  );
  process.exit(0);
}
if (requestedVersion !== undefined) {
  for (const entry of packages) {
    entry.manifest.version = requestedVersion;
    workspaceVersions.set(entry.manifest.name, requestedVersion);
    const path = join(entry.source, "package.json");
    await writeFile(path, `${JSON.stringify(entry.manifest, undefined, 2)}\n`);
  }
  await run(["bun", "install", "--ignore-scripts"], root);
}

const nativeFiles = [
  "Package.swift",
  "ios",
  "android",
  "cpp",
  "nitrogen/generated",
  "nitro.json",
];
const repository = await repositoryUrl();
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
const archives: Array<{
  name: string;
  version: string;
  archive: string;
  tag: string;
}> = [];
for (const entry of packages) {
  const { source, directoryName, manifest } = entry;
  const destination = join(outputDirectory, directoryName);
  await mkdir(destination, { recursive: true });
  const explicitFiles = manifest.files?.slice() ?? ["src"];
  const files = new Set(explicitFiles);
  for (const file of nativeFiles) {
    if (pathExists(join(source, file))) files.add(file);
  }
  for (const file of files) {
    const sourcePath = join(source, file);
    if (pathExists(sourcePath) === false)
      throw new Error(`${manifest.name} declares missing file ${file}.`);
    const destinationPath = join(destination, file);
    await mkdir(dirname(destinationPath), { recursive: true });
    await cp(sourcePath, destinationPath, {
      recursive: true,
      dereference: true,
      filter(path) {
        const name = basename(path);
        return (
          name !== ".git" &&
          name !== ".build" &&
          name !== ".swiftpm" &&
          name !== ".gradle" &&
          name !== ".cxx" &&
          name !== ".kotlin" &&
          name !== "build" &&
          name !== "node_modules"
        );
      },
    });
  }
  await cp(join(root, "LICENSE"), join(destination, "LICENSE"));
  const readmePath = join(source, "README.md");
  if (pathExists(readmePath))
    await cp(readmePath, join(destination, "README.md"));
  for (const dependencies of [
    manifest.dependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
  ]) {
    if (dependencies === undefined) continue;
    for (const [name, range] of Object.entries(dependencies)) {
      if (range === "workspace:*") {
        const version = workspaceVersions.get(name);
        if (version === undefined)
          throw new Error(
            `Cannot resolve workspace dependency ${name} in ${manifest.name}.`,
          );
        dependencies[name] = version;
      } else if (range === "catalog:") {
        const version = rootManifest.workspaces.catalog?.[name];
        if (version === undefined)
          throw new Error(
            `Cannot resolve catalog dependency ${name} in ${manifest.name}.`,
          );
        dependencies[name] = version;
      }
    }
  }
  delete manifest.devDependencies;
  delete manifest.scripts;
  delete manifest.private;
  manifest.files = Array.from(files);
  if (repository !== undefined) {
    manifest.repository = {
      type: "git",
      url: repository,
      directory: `packages/${directoryName}`,
    };
  }
  const manifestPath = join(destination, "package.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
  const archive = join(
    outputDirectory,
    `${directoryName}-${manifest.version}.tgz`,
  );
  await run(
    ["bun", "pm", "pack", "--ignore-scripts", "--quiet", "--filename", archive],
    destination,
  );
  archives.push({
    name: manifest.name,
    version: manifest.version,
    archive: archive,
    tag: manifest.publishConfig?.tag ?? "latest",
  });
}
console.log(`Packed ${archives.length} packages in ${outputDirectory}`);
for (const item of archives) console.log(`- ${item.name}@${item.version}`);

if (values.publish) {
  await run(["npm", "whoami"], root);
  for (const item of archives) {
    const published = await publishedIntegrity(item.name, item.version);
    const integrity = await archiveIntegrity(item.archive);
    if (published !== undefined) {
      if (published !== integrity)
        throw new Error(
          `${item.name}@${item.version} already exists with different contents. Use a new version.`,
        );
      console.log(`Already published ${item.name}@${item.version}`);
      continue;
    }
    console.log(`Publishing ${item.name}@${item.version}`);
    await run(
      [
        "npm",
        "publish",
        item.archive,
        "--access",
        "public",
        "--tag",
        item.tag,
        "--loglevel",
        "warn",
      ],
      root,
    );
  }
}
if (values.publish || values.verify) {
  for (const item of archives) {
    const published = await publishedIntegrity(item.name, item.version);
    if (published === undefined)
      throw new Error(
        `${item.name}@${item.version} is not publicly available yet.`,
      );
    const integrity = await archiveIntegrity(item.archive);
    if (published !== integrity)
      throw new Error(
        `Published contents differ for ${item.name}@${item.version}.`,
      );
  }
  console.log("Verified package versions and contents on npm.");
}
