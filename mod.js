/**
 * Markdown CMS.
 *
 * This module is used as a cli.
 *
 * ```shell
 * > # index a note
 * > bardi index note-23.md
 * > # show help
 * > bardi --help
 * ```
 *
 * To install:
 *
 * ```shell
 * > # install
 * > deno install --allow-net --allow-read --allow-write bardi.js
 * ```
 *
 * @module
 */
import { parse } from "https://deno.land/std@0.203.0/flags/mod.ts";
import { walk } from "https://deno.land/std@0.203.0/fs/walk.ts";
import { ensureDir } from "https://deno.land/std@0.203.0/fs/mod.ts";
import * as uuid from "jsr:@std/uuid";

import "https://unpkg.com/commonmark@0.30.0/dist/commonmark.js";
import { Transform } from "./transform.js";
import { renderMath } from "./auto-render.js";
import { build_inverted_index, search, rank_results } from "./search.js";

import { DOMParser } from "https://deno.land/x/deno_dom/deno-dom-wasm.ts";

let ASSET_HOST = 'https://important-deer-81.deno.dev';
let ID_TYPE = 'slug';

try {
  const config = JSON.parse(await Deno.readTextFile("bardi.json"));
  ({ ASSET_HOST = '', ID_TYPE = 'slug' } = config);
} catch (error) {
  console.error("Error reading or parsing bardi.json:", error);
}

const reader = new commonmark.Parser();
const writer = new commonmark.HtmlRenderer();
const transform = Transform();

let index = [];

/**
 * Parses markdown to AST.
 *
 * @param markdown md content
 * @return AST
 */
const parse_markdown_vanilla = (markdown) => {
  let parsed = reader.parse(markdown);
  return parsed;
}

/**
 * Parses markdown to AST, making transformations.
 *
 * @param markdown md content
 * @return AST and metadata (name, tags)
 */
const parse_markdown = (markdown) => {
  let parsed = reader.parse(markdown);
  var walker = parsed.walker();
  let event, node;
  let name, tags;
//  let imgCount = 0;

  while ((event = walker.next())) {
    node = event.node;

    if (event.entering) {
      // console.log('imgCount', imgCount);
      const loading = "lazy";
      switch (node.type) {
        case "heading":
          if (name === undefined) {
            name = node._firstChild.literal;
            console.log(node.type, node._firstChild.literal);
          }
          break;
        case "html_inline":
          if (node.literal === "<wd-tags>") {
            tags = node.next.literal.split(' ').map(tag => tag.substring(1));
            console.log(tags);
          }
          console.log(node.type, node.literal);
          break;
        case "html_block":
          if (node._htmlBlockType !== 2) {
            if (node.literal.indexOf("img") !== -1) {
              transform.imgInHtmlBlock(node, loading, ASSET_HOST);
            } else if (node.literal.indexOf("video") !== -1) {
              transform.videoInHtmlBlock(node, loading, ASSET_HOST);
            } else if (node.literal.indexOf("ad-glitch-mini") !== -1) {
              node.literal = node.literal
                .replace(/&/g, '&amp;')    // Escape ampersand
                .replace(/</g, '&lt;')     // Escape less-than
                .replace(/>/g, '&gt;')     // Escape greater-than
                .replace(/"/g, '&quot;')   // Escape double-quote
                .replace(/'/g, '&#39;')   // Escape single-quote
              console.log(node.literal);
            }
//            imgCount++;
          }
          break;
        case "image":
          transform.imgNode(node, loading, ASSET_HOST);
//          imgCount++;
          break;
      }
    }
  }

  return { parsed, name, tags };
}


/**
 * Converts markdown to HTML, without indexing.
 *
 * @param id content id
 * @param text md content
 */
const compile_content_vanilla = async (id, text) => {
  const parsed = parse_markdown_vanilla(text);
  const html = writer.render(parsed);
  await Deno.writeTextFile(`${id}.html`, html);
}

/**
 * Converts markdown to HTML, without indexing.
 *
 * @param id content id
 * @param text md content
 */
const compile_content = async (id, text) => {
  const { parsed, tags } = parse_markdown(text);
  const rendered = writer.render(parsed);
  const html = tags && tags.includes("math") ? renderMath(rendered) : rendered;
  await Deno.writeTextFile(`${id}.html`, html);
}


/**
 * Finds content in the index by id.
 *
 * @param id content id
 * @return content metadata and index or -1 if not found
 */
const find_content_in_index_by_id = async (id, path = "index.json") => {
  const index = JSON.parse(await Deno.readTextFile(path));
  const note_meta = index.find(note => note.id === id);
  const note_index = index.findIndex(note => note.id === id);
  return [note_meta, note_index];
}

/**
 * Generates an id based on ID_TYPE from config.
 *
 * @return content id
 */
const gen_id = () => {
  switch (ID_TYPE) {
    case "uuidv4":
      return crypto.randomUUID();
      break;
  }
}

/**
 * Indexes new content or reindexes existing content.
 *
 * Does not sort after indexing, so `index.json` needs to be sorted using `bardi sort`.
 *
 * @param slug note id
 * @param text note md content
 */
const index_content = async (slug, text) => {
  const id = ID_TYPE == "slug" ? slug : (uuid.validate(slug) ? slug : gen_id());
  await Deno.rename(`${slug}.md`, `${id}.md`);
  const { parsed, name, tags } = parse_markdown(text);
  const html = writer.render(parsed);
  await Deno.writeTextFile(`${id}.html`, html);

  try {
    index = JSON.parse(Deno.readTextFileSync("index.json"));
  } catch(error) {
    console.error(error);
  }
  const content_index = index.findIndex(content => content.id === id);

  const content = {
    id,
    time: new Date(),
    name,
    tags
  }
  if (content_index === -1) {
    index.push(content);
  } else {
    index[content_index] = Object.assign({}, index[content_index] , {
      name: content.name,
      tags: content.tags
    });
    // re index if exists without modifying id or time
  }
  Deno.writeTextFileSync("index.json", JSON.stringify(index));
}

/**
 * Indexes content for full text search.
 */
const index_content_for_search = async () => {
  const docs = [];
  
  for (const entry of Deno.readDirSync('.')) {
    if (entry.name.endsWith(".md")) {
      const content = await Deno.readTextFile(entry.name);
      const slug = entry.name.replace(".md", '');
      
      const parsed = parse_markdown_vanilla(content);
      const html = writer.render(parsed);
      let parser = new DOMParser();
      let doc = parser.parseFromString(html, 'text/html');
      docs.push([slug, doc.textContent]);
    }
  }
  
  const index = build_inverted_index([
    ...docs
  ])
  
  const search_results = search(index, "java");
  console.log(search_results);
  const ranking = rank_results(search_results, index);
  console.log(ranking);

  const search_index = {};
//  Deno.writeTextFileSync("search_index.json", JSON.stringify(search_index));
}

/**
 * Removes all markdown and HTML files.
 */
const forget_content = () => {
  for (const entry of Deno.readDirSync('.')) {
    if (entry.name.endsWith(".md") || entry.name.endsWith(".html")) {
      //console.log(entry);
      Deno.removeSync(`./${entry.name}`);
    }
  }
}

/**
 * Compiles all markdown files.
 */
const compile_all = async () => {
  for (const entry of Deno.readDirSync('.')) {
    if (entry.name.endsWith(".md")) {
      const content = await Deno.readTextFile(entry.name);
      const slug = entry.name.replace(".md", '');
      compile_content(slug, content);
    }
  }
}

/**
 * Generate optimized images.
 *
 * By default, in is /img-raw and out is /img.
 */
const optimize_images = async () => {
  const url = new URL("cwebp", import.meta.url).pathname;
  console.log(url);
  
  const SIZE_NAME = {
    320: "xs",
    480: "sm",
    720: "md",
    1080: "lg",
  }
  
  for await (const walkEntry of walk(`${Deno.cwd()}/img-raw`)) {
    if (walkEntry.isFile && walkEntry.name !== ".DS_Store") {
      // get image dimensions
      const file_cmd = new Deno.Command("file", { args: [walkEntry.path] }).outputSync();
      const file_out = new TextDecoder().decode(file_cmd.stdout);
      const [w, h] = file_out.match(/,\s?(\d+\s?x\s?\d+),/)[1]
        .replace(' ','')
        .split('x');
      console.log([w, h]);

      // generate sizes
      const dir = walkEntry.path.replace("img-raw", "img").replace(walkEntry.name, '');
      // console.log(dir);
      await ensureDir(dir);
      // console.log(walkEntry.name, walkEntry.path);
      const output = walkEntry.path.replace("img-raw", "img")
        .replace(".png", ".webp")
        .replace(".jpeg", ".webp")
        .replace(".jpg", ".webp");
      const gen_sizes = [480, 720, 1080].filter(s => s < w);
      console.log(gen_sizes);
      gen_sizes.forEach(size => {
        new Deno.Command(url, { args: [walkEntry.path, "-resize", `${size}`, "0", "-o", output.replace(".webp", `_${SIZE_NAME[size]}.webp`)] }).outputSync();
      });
      
      if (w > 2160) {
        new Deno.Command(url, { args: [walkEntry.path, "-resize", "2160", "0", "-o", output] }).outputSync();
      } else {
        new Deno.Command(url, { args: [walkEntry.path, "-o", output] }).outputSync();
      }
    }
  }
}

const main = async () => {
  console.log(Deno.args);
  console.log(parse(Deno.args));
  
  const args = parse(Deno.args, {
    alias: {
      h: "help"
    }
  });
  
  const [command, target] = args._;
  const slug = target ? target.endsWith(".md") ? target.replace(".md", '') : target : undefined;
  
  if (args.help) {
    print_usage();
    Deno.exit();
  }
  
  switch (command) {
    // index note-23.md
    case "index":
      const content = await Deno.readTextFile(target);
      index_content(slug, content);
      break;
    // index note-23.md
    case "search_index":
      index_content_for_search();
      break;
    // compile note-23.md
    case "compile":
      const content_ = await Deno.readTextFile(target);
      compile_content(slug, content_);
      break;
    case "compile_vanilla":
      const content__ = await Deno.readTextFile(target);
      compile_content_vanilla(slug, content__);
      break;
    case "compile_all":
      compile_all();
      break;
    // remove note-27.md
    case "remove":
      index = JSON.parse(await Deno.readTextFile("index.json"));
      let [note_meta, note_index] = await find_content_in_index_by_id(slug);
      index.splice(note_index, 1);
      await Deno.remove(`./${slug}.md`);
      await Deno.remove(`./${slug}.html`);
      await Deno.writeTextFile("index.json", JSON.stringify(index));
      break;
    // sort
    case "sort":
      index = JSON.parse(await Deno.readTextFile("index.json"));
      index.sort((a, b) => new Date(b.time) - new Date(a.time));
      await Deno.writeTextFile("index.json", JSON.stringify(index));
      break;
    case "optimize_images":
      optimize_images();
  }
}

const print_usage = () => {
  console.log(`Markdown CMS.

INSTALL:
  deno install --allow-net --allow-read --allow-write bardi.js

USAGE:
  bardi [command] [target] [options]

OPTIONS:
  -h, --help            Prints help information
  `);
}

if (import.meta.main) {
  main();
}
