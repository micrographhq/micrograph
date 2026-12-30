---
title: Command line
nav: CLI
description: Resize and convert images from a terminal or create several sizes in one run.
group: Integrations
order: 12.1
---

The native CLI reads JPEG, WebP, PNG and GIF files. Use it from a shell, a build script or a server process.

## Install

Check [GitHub Releases](https://github.com/micrographhq/micrograph/releases) for an archive matching your operating system and processor. If one is available, download it and its `.sha256` file. For example, on Linux x64, run these commands in the download directory.

```sh
sha256sum -c micrograph-linux-x64.tar.gz.sha256
tar -xzf micrograph-linux-x64.tar.gz
export PATH="$PWD/micrograph-linux-x64:$PATH"
```

Keep the executable and its shared library in the same directory. The command above adds that directory to your current shell’s path. If there’s no matching download and you have the source, [build the CLI with Blood](/docs/blood).

## Resize and convert

```sh
micrograph input.jpg result.webp --size 800 --quality 80
```

This fits the image inside 800 × 800 pixels while preserving its proportions. The output extension selects JPEG (`.jpg` or `.jpeg`), WebP (`.webp`) or PNG (`.png`). Existing files are never overwritten.

## Create multiple sizes

```sh
micrograph input.jpg preview.webp --sizes 160,400,800
```

This writes `preview-160.webp`, `preview-400.webp` and `preview-800.webp`. Omit the output name to write JPEGs beside the input, such as `input-160.jpg`.

## Options

| Option | Purpose |
| --- | --- |
| `--size` | Fits the image inside a square. 1 to 4096, default 800 |
| `--sizes` | Up to eight distinct sizes in one run, in place of `--size` |
| `--quality` | 1 to 100, default 80 |
