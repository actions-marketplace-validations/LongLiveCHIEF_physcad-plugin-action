# Package PhysCAD Plugin

A GitHub Action that checks a [PhysCAD](https://physcad.io) plugin and packages it as a `.physcadplugin` file.

```yaml
steps:
  - uses: actions/checkout@v7
  - id: package
    uses: LongLiveCHIEF/physcad-plugin-action@v1.0.0
  - uses: actions/upload-artifact@v7
    with:
      name: plugin
      path: ${{ steps.package.outputs.file }}
```

It uses the version already in plugin.json, needs no token, and publishes nothing. To attach the package to a GitHub release,
which needs the `contents: write` permission:

```yaml
  - run: gh release create "v$VERSION" "$FILE" --generate-notes
    env:
      GH_TOKEN: ${{ github.token }}
      VERSION: ${{ steps.package.outputs.version }}
      FILE: ${{ steps.package.outputs.file }}
```

## Inputs

All are optional.

| Input | Default | |
| --- | --- | --- |
| `path` | `.` | The plugin's folder, with plugin.json at its top. |
| `files` | see below | The files to package, one path or glob per line, relative to the plugin's folder. |
| `output-dir` | `dist` | The folder to write the package to. It is created if needed. |
| `file-name` | `<last part of id>-<version>` | The package's file name. `{version}` is replaced by the version in plugin.json, and `.physcadplugin` is added if missing. |

## Outputs

| Output | Example | |
| --- | --- | --- |
| `file` | `dist/my-plugin-1.2.3.physcadplugin` | The path of the package, relative to the workspace. |
| `file-name` | `my-plugin-1.2.3.physcadplugin` | The package's file name. |
| `id` | `com.example.my-plugin` | The plugin's id, from plugin.json. |
| `version` | `1.2.3` | The plugin's version, from plugin.json. |

## Which files are packaged

By default, every file in the plugin's folder except those matching `devIgnore` in plugin.json, and files and folders whose
name starts with a dot. The files are read as they are on disk, so build or change them before this step.

To choose them yourself, list them. Only these are packaged then, and `devIgnore` is not used:

```yaml
  - uses: LongLiveCHIEF/physcad-plugin-action@v1.0.0
    with:
      files: |
        plugin.json
        *.js
        panel.html
        icon.svg
        data/**
```

`*` matches within one folder and `**` across folders. `node_modules`, `.git`, `.physcadplugin` files and symbolic links are
never packaged. The log lists what was.

## What is checked

The action fails, and writes no package, when:

- plugin.json is missing, isn't valid JSON, or has no `id`, `version` or `main`
- a file plugin.json names (`main`, `icon`, `iconDark`, a panel's `html`, a feature's `build`) is not packaged
- a file a panel's page loads with `<script>`, `<link>`, `<img>` or `<source>` is not packaged
- a line in `files` matches nothing

It can't see files that scripts load while running, such as with `physcad.plugin.file()`.

## Development

There is nothing to install or build. With Node 24, run the tests with `npm test`.
