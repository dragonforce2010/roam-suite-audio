> **Superseded by [Roam Suite: Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes)** — a docked player with timestamps while you type. This v0.1 extension is no longer developed.
>
> **已由 [Roam Suite: Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes) 取代**，本 v0.1 扩展不再维护。

# Roam Suite: Audio

**从播客、访谈和讲座中截取 A–B 片段，连同笔记保存为 Roam 块，并精确回放该区间——为 [Roam Research](https://roamresearch.com) 移植自一个 Logseq 插件。**

![Audio：片段播放器与笔记](docs/media/hero.webp)

**▶ 在 YouTube 观看 2 分 40 秒演示视频**（本扩展从 2:06 开始）：[https://youtu.be/ux15_PK0hUc?t=126](https://youtu.be/ux15_PK0hUc?t=126)

[![Roam Suite 演示视频](docs/media/video-thumbnail.webp)](https://youtu.be/ux15_PK0hUc?t=126)

[English](README.md)

## 亮点

- **片段而不是时间戳。** 设置 A 和 B（手输或取当前播放位置），播放一次或循环，然后保存。片段成为可读的块，笔记成为它的子块。
- **随处回放。** 已保存的片段可以重新载入播放器，也可以作为普通 `((块引用))` 引用到其他页面。
- **字幕转片段。** 粘贴或打开 SRT/WebVTT 文件，预览字幕并逐行提示问题，再导入需要的行。重复导入会更新而不是重复创建。
- **本地文件不上传。** 本地录音只在浏览器中播放，按内容哈希识别，改名后仍能匹配。远程地址必须是公开 HTTPS（带凭证或签名的链接会被拒绝）。
- **中英文界面。**

## 安装

1. 在 Roam 左侧栏打开 **Roam Depot**。
2. 搜索 **Roam Suite: Audio**，点击 **Install**。
3. 按 `Cmd/Ctrl + P`，运行 **[Roam Suite] Audio: clip player and notes**（音频：片段播放器与笔记）。

## 使用

### 保存带笔记的片段

![保存带笔记的片段](docs/media/clip.gif)

1. 打开 **音频：片段播放器与笔记**。
2. 载入音频：粘贴 **公开音频 URL**（及名称）后点 **载入 URL**，选择本地文件，或点 **使用测试音频（8 秒）** 先试试。
3. 设置 **开始 A** 和 **结束 B**（`mm:ss`，可带小数），或用 **从播放位置设 A / 设 B**。**浏览完整音频** 可在整段里拖动寻找区间。
4. 填写 **片段标题**，选择 **保存到页面**，写下笔记，点 **播放片段**（勾选 **A–B 循环** 可重复）。
5. 点 **保存片段和笔记**。片段写入目标页面，音频来源只在 **音频来源库页面** 记录一次。

保存的片段是普通块，第一行本身可读，笔记是子块：

```text
Audio clip 00:01–00:03.500: Customer quote: onboarding
source:: Audio: Roam test tone.wav
rps-audio-source:: {…}   ← 机器可读的来源与区间，用于回放
rps-audio-clip:: {…}
  - Skipped the tutorial on day one. Link to Research.
```

### 字幕导入为片段

![导入字幕](docs/media/subtitles.gif)

1. 先载入音频。
2. 展开“导入 SRT / WebVTT 字幕”，打开字幕文件或把文本粘贴到 **字幕文本**，点 **预览字幕**。
3. 取消不需要的行，点 **导入所选字幕**，每一行成为一个带文字的片段。
4. 之后用 **搜索片段和来源** 查找，点 **载入片段** 回放。

## 写入了什么

只有保存或导入时，才会在你选择的页面写入片段块、来源块及笔记。不上传任何内容。关闭面板会停止所有播放。

## 致谢

改编自 Nick Knight 的 [logseq-audiosnippet-plugin](https://github.com/tinpotnick/logseq-audiosnippet-plugin)（MIT，声明见 `licenses/`）。

**Roam Suite** 系列：[Navigation](https://github.com/dragonforce2010/roam-suite-navigation) · [Knowledge](https://github.com/dragonforce2010/roam-suite-knowledge) · [Tasks](https://github.com/dragonforce2010/roam-suite-tasks) · [Metrics](https://github.com/dragonforce2010/roam-suite-metrics) · [Graph Health](https://github.com/dragonforce2010/roam-suite-graph-health) · [Audio](https://github.com/dragonforce2010/roam-suite-audio)

## 从源码构建

Roam Depot 会运行仓库根目录的 `build.sh`，从 `source/` 构建 `extension.js`（未压缩）。本地复现：

```bash
./build.sh
shasum -a 256 extension.js   # 与 build.json 中的 sha256 一致
```
