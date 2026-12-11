<div align="center">

<img src="build/icon.png" width="96" alt="CosyVoice Studio" />

# CosyVoice Studio

**让文字栩栩如「声」—— 开箱即用的 CosyVoice 桌面端**

基于 Fun-CosyVoice3 的 Windows 桌面应用 · Material 3 设计 · 无需命令行

</div>

<div align="center">

| 音色广场 | 合成工作台 |
| --- | --- |
| <img src="docs/s-square.png" width="420" /> | <img src="docs/s-synth.png" width="420" /> |

| 克隆工作台 | 合成服务 |
| --- | --- |
| <img src="docs/s-clone.png" width="420" /> | <img src="docs/s-stream.png" width="420" /> |

</div>

---

## ✨ 功能一览

- **🎙️ 零样本声音克隆** — 上传音频或直接录音，3 秒样本即可克隆专属音色；支持 WMA 等格式自动转码
- **🗣️ 语音合成** — 19 个预置音色（普通话、方言、外语、情绪风格），支持语速/情感/音量/风格等细粒度控制，插入呼吸、笑声等副语言标签
- **⏯️ 流式输出** — 逐句边生成边播放，长文本无需等待
- **🕑 合成历史** — 完整保留每次合成，支持回放、筛选与导出
- **🌐 局域网 API 服务** — 一键对外开放 OpenAI 风格接口，其他设备/应用可远程调用，支持 API Key 鉴权
- **🎨 Material 3 界面** — 浅色 / 深色主题，全键盘可达，中文原生体验
- **⚙️ 双推理引擎** — NVIDIA 显卡走 CUDA 加速，无显卡走 OpenVINO，均可在线下载

## 📥 安装

前往 [**Releases**](https://github.com/yuukisnow1208/CosyVoice-Studio/releases) 下载最新版 `CosyVoice_Studio_x.x.x_Beta_Setup.exe`，双击安装即可（也可从 [ModelScope](https://modelscope.cn/models/yuukisnow/cosyvoice-studio-env/files) 下载）。

**系统要求**

| 项目 | 要求 |
| --- | --- |
| 系统 | Windows 10 / 11（x64） |
| 显卡 | 可选。NVIDIA 显卡可启用 CUDA 加速；无显卡自动使用 OpenVINO（CPU） |
| 磁盘 | 安装约 100 MB；首次启动按需下载推理环境与模型 |

## 🚀 首次启动

安装包**不内置**推理环境与模型（纯下载体积只有约 90 MB），首次启动会弹出向导，按需从 ModelScope 国内直连下载（全部支持断点续传）：

1. **推理环境**（必选其一）
   - `CPU 环境` 约 210 MB —— 无显卡也能跑，速度约为实时的 1/3
   - `GPU 加速包` 约 2.3 GB —— 含 CUDA 与 OpenVINO 完整运行时，N 卡推荐
2. **语音模型**（必选其一）
   - `精简版` 约 5.4 GB —— 日常使用推荐
   - `完整版` 约 9.1 GB —— 音质与稳定性更佳

下载完成后即可直接使用；以上内容都可在应用内的 **下载管理** 页随时补装或卸载。

## 🎧 快速上手

1. **音色广场**：挑一个喜欢的音色，点击试听，点「开始合成」直接让它说话
2. **合成工作台**：写好文本、调节语气流速、插入 `[breath]` `[laughter]` 等标签，`Ctrl+Enter` 立即合成
3. **克隆工作台**：三步入库 —— 提供 3~30 秒清晰人声 → 核对样本文本 → 命名入库
4. **合成服务**：打开「对外合成接口」，局域网内的其他设备即可通过 HTTP API 调用你的音色

## ❓ 常见问题

<details>
<summary><b>合成时报错 / 启动显示"后端启动失败"</b></summary>

打开 **下载管理** 页确认推理环境与模型均已安装；首次配置后需要重启应用使新环境生效。
</details>

<details>
<summary><b>上传 WMA / WMV 提示无法播放</b></summary>

浏览器内核不支持 Windows Media 容器。0.3.61 起，若电脑装有 ffmpeg 会自动转码；否则请先将音频转为 WAV / MP3 / M4A 再上传。
</details>

<details>
<summary><b>局域网 API 如何鉴权</b></summary>

在 **合成服务** 页开启 API 鉴权并设置 Key；本机调用始终免鉴权，外部客户端需携带 Key 访问。
</details>

<details>
<summary><b>想释放磁盘空间</b></summary>

下载管理页支持卸载模型与推理环境；预置音色随应用自带，不占额外空间。
</details>

## 🛠️ 从源码构建

```bash
git clone https://github.com/yuukisnow1208/CosyVoice-Studio.git
cd CosyVoice-Studio
npm install
npm run dev      # 开发模式
npm run dist     # 打包 Windows 安装包
```

- 前端：React + TypeScript + Electron，Material 3 设计体系
- 推理后端：见姊妹仓库 [yuukisnow1208/CosyVoice](https://github.com/yuukisnow1208/CosyVoice)（在 [QwenAudio/CosyVoice](https://github.com/QwenAudio/CosyVoice) 上游基础上的服务化 fork）
- 模型与环境托管：[ModelScope · yuukisnow/cosyvoice-studio-env](https://modelscope.cn/models/yuukisnow/cosyvoice-studio-env)

## 🙏 致谢

- [QwenAudio / Fun-CosyVoice3](https://github.com/QwenAudio/CosyVoice) — 语音合成模型
- [Material 3](https://m3.material.io/) — 设计体系

> ⚠️ 本软件仅供个人学习与研究使用，请勿用于伪装他人声音等违法违规用途；预置音色为演示样本，相关权利归原作者所有。
