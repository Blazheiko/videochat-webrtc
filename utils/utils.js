import fs from "node:fs/promises";
import path from "node:path";
import { BINARY_EXTENSIONS } from "./mime-types.js";

const STATIC_PATH = path.join(process.cwd(), "./public");

const ALLOWED_STATIC_EXTENSIONS = new Set([
    "html",
    "htm",
    "css",
    "js",
    "mjs",
    "webmanifest",
    "manifest",
    "json",
    "txt",
    "xml",
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "svg",
    "ico",
    "bmp",
    "avif",
    "woff",
    "woff2",
    "ttf",
    "otf",
    "mp3",
    "mp4",
    "webm",
    "ogg",
    "oga",
    "wav",
]);

const isUrlSafe = (url) =>
    !url.includes("..") &&
    !url.includes("\0") &&
    !url.toLowerCase().includes("%2e%2e") &&
    !url.includes("%00");

const binaryExtensions = new Set(BINARY_EXTENSIONS);
const isBinaryExtension = (ext) => binaryExtensions.has(ext);

const cache = new Map();

const cacheFile = async (filePath) => {
    const ext = path.extname(filePath).substring(1).toLowerCase();
    if (!ALLOWED_STATIC_EXTENSIONS.has(ext)) return;
    const isBinary = isBinaryExtension(ext);
    const data = await fs.readFile(filePath, isBinary ? null : "utf8");
    const key = filePath.substring(STATIC_PATH.length);
    cache.set(key, data);
};

const cacheDirectory = async (directoryPath) => {
    const files = await fs.readdir(directoryPath, { withFileTypes: true });
    for (const file of files) {
        if (file.name.startsWith(".")) continue;
        const filePath = path.join(directoryPath, file.name);
        if (file.isDirectory()) await cacheDirectory(filePath);
        else await cacheFile(filePath);
    }
};

export const cacheStaticSource = async () => {
    await cacheDirectory(STATIC_PATH);
    // logger.info('Success cache Directory ' + STATIC_PATH);
    const indexHtml = cache.get("/index.html");
    if (indexHtml !== undefined && indexHtml !== "") {
        cache.set("/", indexHtml);
    }
    return cache;
};
