# jnotes2pdf

把云记（JiDe）导出的 `.Jnotes` 笔记本文件转换为 PDF 的零依赖 Node.js 工具。

项目直接解析 `.Jnotes` 容器和 `.Jzip` 记录流，不依赖云记客户端：

- **手写笔记**：按矢量笔迹重绘，保留颜色、粗细、透明度、笔压变化、纸张底色/纹理和插入图片。
- **导入 PDF 的笔记本**：直出原始 PDF（保留文字层与矢量内容），并能把手写批注以增量更新的方式叠加到原页面上。
- **批量处理 + 结果报告**：一次转换整个目录，并生成 `_report.csv`，标出成功、空白、批注未合并、页数不一致或损坏文件。

> 本项目是社区逆向项目，与云记官方无关。格式由样本分析得到，详见 [docs/FORMAT.md](docs/FORMAT.md)。

## 环境要求

- Node.js 18 或更新版本
- 不需要安装任何第三方依赖

如果在没有 Node.js 的 Windows 环境中运行，也可以把环境变量 `JNOTES2PDF_ELECTRON` 指向一个 Electron 可执行文件，`run.cmd` 会以 Node 模式调用它。

## 安装

把本目录克隆或下载到本机后即可直接运行：

```bash
cd jnotes2pdf-project
npm install
```

`npm install` 只用于安装本项目自身（没有运行时依赖）。如果希望使用 `jnotes2pdf` 命令，可以执行 `npm link`，或在当前目录使用 `node bin/jnotes2pdf.cjs`。

## 使用

转换单个文件：

```bash
node bin/jnotes2pdf.cjs "./notes/example.Jnotes" "./notes-pdf"
```

转换一个目录下的所有 `.Jnotes`（不递归子目录）：

```bash
node bin/jnotes2pdf.cjs "./notes" "./notes-pdf"
```

输出目录可以省略，默认是输入文件/目录旁边的 `pdf/`。

Windows 下也可以运行：

```bat
run.cmd ".\notes" ".\notes-pdf"
```

### 命令行选项

| 选项 | 说明 |
|---|---|
| `--grid=<n>` | 纸张纹理步长（原画布单位，默认 `62`，越小越密） |
| `--no-texture` | 不生成纸张纹理，只铺底色 |
| `--no-pressure` | 所有笔迹使用固定线宽，不按笔压变化 |
| `-h`, `--help` | 显示帮助 |
| `-v`, `--version` | 显示版本 |

## 输出与报告

每处理一个 `.Jnotes` 会生成一个同名 PDF；输出目录下同时写入 `_report.csv`（UTF-8 带 BOM，可直接用 Excel 打开）。

报告字段：

| 列 | 含义 |
|---|---|
| `file` | 源文件名 |
| `status` | 结果判定，见下表 |
| `kind` | `vector`=按笔迹重绘；`pdf`=直出内嵌 PDF；`pdf+ink`=PDF 原件 + 批注合并 |
| `outPages` | 输出 PDF 页数 |
| `sourcePages` | 笔记本页面记录数 |
| `sizeBytes` | 输出文件大小 |
| `detail` | 判定说明或失败原因 |

`status` 取值：

| 状态 | 含义 | 处理建议 |
|---|---|---|
| `ok` | PDF 头尾完整，处理正常 | 无需处理 |
| `annotations-dropped` | PDF 原件已直出，但批注未能合并（加密、结构不支持或超过大小上限） | 内容可正常阅读，仅缺批注 |
| `page-mismatch` | 内嵌 PDF 页数与笔记本页数不一致 | 抽查该 PDF 是否完整 |
| `blank` | 矢量输出中没有任何笔迹 | 确认原笔记是否确实为空白/仅图片 |
| `broken` | 输出文件头尾校验失败 | 重新转换并检查源文件 |
| `error` | 转换抛出异常（源文件损坏等） | 查看命令行错误和 `detail` |

## 转换能力

| 能力 | 状态 |
|---|---|
| 笔迹颜色、线宽、透明度、圆角连接 | 支持 |
| 笔压粗细变化 | 支持（按每点 `p` 值量化成多段线宽） |
| 页面底色、方格/横线/点阵纹理 | 支持（按纸张名称合成，见下方说明） |
| 插入图片 PNG/JPEG（含透明通道） | 支持 |
| 封面页背景图 | 支持 |
| 内嵌 PDF 直出 | 支持 |
| 内嵌 PDF 的批注合并（增量更新） | 支持部分 PDF 结构 |
| 橡皮擦归零笔迹 | 跳过 |
| 独立文字框图层的富文本 | 未实现；当前记录类型解析容不下未出现的新格式 |

### 纸张纹理说明

`.Jnotes` 中通常只记录纸张名称（例如 `PageBg/Black_Graph_Paper`）和底色 `bgColor`，不包含网格线间距、线色、透明度等客户端渲染参数。因此本项目按名称合成纹理，默认按 62 单位（1240×1754 画布约 20 列）绘制低对比线/点；它接近原稿，但不保证与云记客户端逐像素一致。需要精确外观时请使用云记客户端。

### 内嵌 PDF 批注合并

对于“先导入 PDF，再在上面写批注”的笔记本，程序不会把页面当手写纸重绘，而是：

1. 保留原始 PDF 内容、文字层、页面尺寸和页序；
2. 向每页追加一个 PDF 内容流来绘制批注；
3. 通过 PDF 增量更新写入新的页面对象和 xref，`/Prev` 指回原 xref。

已处理的 PDF 结构包括：经典 xref、压缩对象流（`/ObjStm`）、多层 `/Pages` 页树、页面 `/Rotate` 90/180/270。若内嵌 PDF 页数少于笔记本页数，按顺序只对齐前 N 页，并在报告中注明。

### 项目级限制

- 每一页按 A4（595.28×841.89 pt）输出；原画布通常为 1240×1754。
- 笔压变化会产生较多描边指令，PDF 可能明显变大；介意体积时使用 `--no-pressure`。
- 内嵌 PDF 的批注合并不支持加密 PDF、异常的 `/Contents` 结构，以及单个内嵌 PDF 超过 320 MB 的情况。
- 文字框/富文本的解析尚未实现。若后续导出格式出现新的记录类型，需要在 `src/jnotes/records.cjs` 中扩展。
- 目录输入只扫描一层 `.Jnotes` 文件，不递归子目录。

## 作为库使用

```js
const { convertFile, checkResult } = require('./src/index.cjs');

const result = convertFile('example.Jnotes', 'output', {
  texture: true,
  pressure: true,
  gridStep: 62,
});

console.log(result.outFile, result.kind, result.pages);
const report = checkResult('example.Jnotes', result);
console.log(report.status, report.detail);
```

主要导出：

- `convertFile(inputFile, outDir, options)`：转换单个文件，返回 `outFile`、`pages`、`kind` 等元数据。
- `checkResult(name, result)`：对输出 PDF 做基本完整性判定。
- `readInnerStream(file)` / `readContainer(buffer)`：读取 `.Jnotes` 内的 `.Jzip` 流。
- `scanRecords(buffer)`：扫描记录流，返回 `NOTE/PAGE/STROKE/IMAGE/COVER/PDF` 记录。
- `mergeAnnotations(buffer, pages, inks)`：把批注内容流增量合并进 PDF。
- `strokeCommands(stroke, options)`、`textureOps(...)`：生成单个笔画/纹理的 PDF 操作符。
- `DEFAULT_OPTIONS`、`resolveOptions`：解析和校验选项。

## 项目结构

```text
jnotes2pdf-project/
├── bin/jnotes2pdf.cjs              # CLI 入口
├── src/
│   ├── index.cjs                   # 库入口
│   ├── cli.cjs                     # 参数解析、批量处理和汇总
│   ├── convert.cjs                 # 单文件转换流程
│   ├── options.cjs                 # 选项默认值和校验
│   ├── validate.cjs                # 输出完整性判定
│   ├── report.cjs                  # CSV 报告
│   ├── jnotes/
│   │   ├── archive.cjs             # ZIP/.Jzip 读取
│   │   └── records.cjs             # 记录流扫描
│   ├── render/
│   │   ├── strokes.cjs             # 笔迹 + 笔压
│   │   ├── paper.cjs               # 纸张纹理
│   │   └── images.cjs              # PNG 解码/JPEG 尺寸
│   ├── pdf/
│   │   ├── writer.cjs              # 最小 PDF 生成器
│   │   └── merge-annotations.cjs   # 内嵌 PDF 批注增量合并
│   └── util/
│       ├── bytes.cjs               # 大小端读取/括号匹配
│       └── format.cjs              # 数值和颜色格式化
├── test/                           # Node 内置测试运行器测试
├── docs/FORMAT.md                  # 文件格式与合并细节
├── .github/workflows/ci.yml        # CI
├── run.cmd                         # Windows 便捷入口
├── package.json
├── LICENSE
└── CHANGELOG.md
```

## 开发

```bash
npm test
```

测试只使用 Node.js 内置模块，构造小型合成 `.Jnotes`/PDF：

- 记录流解析；
- 纸张纹理与笔压指令；
- PDF 增量更新（含旋转页和加密降级）；
- 从 `.Jnotes` 到 PDF 的端到端转换和输出校验。

欢迎通过 issue 或 PR 补充新的 `.Jnotes` 版本样本结构（请注意不要上传包含隐私内容的原始笔记）。贡献说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE)
