// Replay an installed game's own rules XML into the two SQLite databases that
// prepare_browser_databases.mjs reads. The game's caches cannot be used for
// this once a mod packaged as DLC (such as Lekmod) has been loaded.
// node scripts/build_vanilla_databases.mjs "<Civilization V>/Assets" [output]
import fs from "node:fs/promises";
import path from "node:path";
import initSqlJs from "sql.js";

const [assets, output = "build/vanilla-databases"] = process.argv.slice(2);
if (!assets) throw new Error("Supply the Civilization V Assets directory");
// Load order: base game, shared DLC text, civilization packs, Gods and Kings,
// then Brave New World, whose files replace earlier files with the same name.
// Other DLC folders (including mods) are ignored.
const PACKS = [
  "Shared",
  "DLC_01",
  "DLC_02",
  "DLC_03",
  "DLC_04",
  "DLC_05",
  "DLC_06",
  "DLC_Deluxe",
  "DLC_07",
  "Expansion",
].map((name) => path.join(assets, "DLC", name));
const EXPANSION = path.join(assets, "DLC", "Expansion2");
const TABLES = new Set([
  "Civilizations",
  "MinorCivilizations",
  "Religions",
  "Terrains",
  "Features",
  "Defines",
  "Routes",
  "PlayerColors",
  "Colors",
  "Units",
  "Civilization_CityNames",
  "Language_en_US",
]);

async function xmlFiles(root, accept = () => true) {
  const entries = await fs.readdir(root, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((e) => e.isFile() && /\.xml$/i.test(e.name))
    .map((e) => path.join(e.parentPath, e.name))
    .filter(accept)
    .sort();
}
const decode = (text) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, n) =>
      String.fromCodePoint(parseInt(n, hex ? 16 : 10)),
    )
    .replace(/&amp;/g, "&");
/** Elements, attributes and text are all the game's data files use. */
function parseXml(source) {
  const root = { name: "", attributes: {}, children: [], text: "" };
  const stack = [root];
  const text = source.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, "");
  let end = 0;
  for (const m of text.matchAll(
    /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g,
  )) {
    stack.at(-1).text += decode(text.slice(end, m.index));
    end = m.index + m[0].length;
    if (m[1]) {
      if (stack.length < 2 || stack.pop().name !== m[2])
        throw new Error(`unbalanced </${m[2]}>`);
      continue;
    }
    const node = { name: m[2], attributes: {}, children: [], text: "" };
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
      node.attributes[a[1]] = decode(a[2] ?? a[3]);
    stack.at(-1).children.push(node);
    if (!m[4]) stack.push(node);
  }
  if (stack.length !== 1) throw new Error(`unclosed <${stack.at(-1).name}>`);
  return root;
}
const fields = (node) => ({
  ...node.attributes,
  ...Object.fromEntries(node.children.map((c) => [c.name, c.text.trim()])),
});
const value = (raw, type) =>
  type === "boolean"
    ? Number(/^(true|1)$/i.test(raw))
    : type !== "text" && /^-?\d*\.?\d+$/.test(raw)
      ? Number(raw)
      : raw;

const SQL = await initSqlJs();
const db = new SQL.Database();
const columns = new Map();
const quote = (name) => `"${name.replaceAll('"', '""')}"`;
function define(table, definitions) {
  if (columns.has(table)) return;
  const types = new Map();
  const sql = definitions.map(({ attributes: a }) => {
    types.set(a.name, a.type);
    if (a.primarykey === "true" && a.type === "integer")
      return `${quote(a.name)} INTEGER PRIMARY KEY AUTOINCREMENT`;
    const fallback =
      a.default === undefined || a.default === "NULL"
        ? ""
        : ` DEFAULT ${typeof value(a.default, a.type) === "number" ? value(a.default, a.type) : `'${a.default.replaceAll("'", "''")}'`}`;
    return `${quote(a.name)}${a.unique === "true" ? " UNIQUE" : ""}${fallback}`;
  });
  db.run(`CREATE TABLE ${quote(table)} (${sql.join(",")})`);
  columns.set(table, types);
}
function where(table, conditions) {
  const keys = Object.keys(conditions);
  return {
    sql: keys.length
      ? " WHERE " + keys.map((k) => `${quote(k)}=?`).join(" AND ")
      : "",
    values: keys.map((k) => value(conditions[k], columns.get(table).get(k))),
  };
}
const problems = [];
function apply(table, node, file) {
  const types = columns.get(table);
  if (node.name === "Delete") {
    const { sql, values } = where(table, fields(node));
    db.run(`DELETE FROM ${quote(table)}${sql}`, values);
  } else if (node.name === "Update") {
    const part = (name) =>
      fields(
        node.children.find((c) => c.name === name) ?? {
          attributes: {},
          children: [],
        },
      );
    const set = part("Set"),
      condition = where(table, part("Where"));
    const keys = Object.keys(set);
    db.run(
      `UPDATE ${quote(table)} SET ${keys.map((k) => `${quote(k)}=?`).join(",")}${condition.sql}`,
      [...keys.map((k) => value(set[k], types.get(k))), ...condition.values],
    );
  } else if (node.name === "Row" || node.name === "Replace") {
    const row = Object.fromEntries(
      Object.entries(fields(node)).filter(([k]) => types.has(k)),
    );
    const keys = Object.keys(row);
    try {
      db.run(
        `INSERT ${node.name === "Replace" ? "OR REPLACE " : ""}INTO ${quote(table)} (${keys.map(quote).join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
        keys.map((k) => value(row[k], types.get(k))),
      );
    } catch (error) {
      problems.push(
        `${path.basename(file)}: ${table} ${row.Type ?? row.Tag ?? row.Name}: ${error.message}`,
      );
    }
  }
}
async function load(file) {
  const [data] = parseXml(await fs.readFile(file, "utf8")).children;
  for (const node of data?.children ?? []) {
    if (node.name === "Table" && TABLES.has(node.attributes.name))
      define(
        node.attributes.name,
        node.children.filter((c) => c.name === "Column"),
      );
    else if (TABLES.has(node.name) && columns.has(node.name))
      for (const row of node.children) apply(node.name, row, file);
  }
}
async function loadPackage(directory) {
  const manifest = (await fs.readdir(directory)).find((n) =>
    /\.civ5pkg$/i.test(n),
  );
  const files = await xmlFiles(directory, (f) => !isForeignText(f));
  const byName = new Map(files.map((f) => [path.basename(f).toLowerCase(), f]));
  const listed = (
    await fs.readFile(path.join(directory, manifest), "utf8")
  ).replace(/<!--[\s\S]*?-->/g, "");
  for (const m of listed.matchAll(/<(?:GameData|TextData)>([^<]+)</g)) {
    const name = m[1].trim().toLowerCase();
    const file = byName.has(name)
      ? (replacements.get(name) ?? byName.get(name))
      : undefined;
    if (file) await load(file);
  }
}
const isForeignText = (file) =>
  /[\\/](?:DE_DE|ES_ES|FR_FR|IT_IT|JA_JP|KO_KR|PL_PL|RU_RU|ZH_Hant_HK)[\\/]|[\\/]Scenarios?[\\/]/i.test(
    file,
  );

// Text rows may legitimately repeat; conflicting names stay unresolved later.
define("Language_en_US", [
  { attributes: { name: "ID", type: "integer", primarykey: "true" } },
  { attributes: { name: "Tag", type: "text" } },
  { attributes: { name: "Text", type: "text" } },
]);
const replacements = new Map(
  (
    await xmlFiles(path.join(EXPANSION, "Gameplay"), (f) => !isForeignText(f))
  ).map((f) => [path.basename(f).toLowerCase(), f]),
);
const base = path.join(assets, "Gameplay", "XML");
const baseFiles = (await xmlFiles(base)).map(
  (f) => replacements.get(path.basename(f).toLowerCase()) ?? f,
);
// Religions are defined by an expansion-only file rather than the package list.
baseFiles.push(replacements.get("civ5religions.xml"));
db.run("BEGIN");
for (const file of baseFiles) await load(file);
for (const directory of [...PACKS, EXPANSION]) await loadPackage(directory);
db.run("COMMIT");
await fs.mkdir(output, { recursive: true });
for (const name of ["ruleset-source.db", "localization-source.db"])
  await fs.writeFile(path.join(output, name), db.export());
for (const table of TABLES)
  process.stdout.write(
    `${table}: ${db.exec(`SELECT COUNT(*) FROM ${quote(table)}`)[0].values[0][0]}\n`,
  );
for (const problem of problems) process.stderr.write(`skipped ${problem}\n`);
db.close();
