# 第三方依赖与素材来源

## 运行时依赖

| 依赖 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| react | ^18.3.1 | MIT | UI 组件 |
| react-dom | ^18.3.1 | MIT | DOM 渲染 |
| zustand | ^4.5.5 | MIT | 工程状态管理 |
| immer | ^10.1.1 | MIT | 不可变状态更新与撤销快照 |
| [@breezystack/lamejs](https://github.com/shijinyu/lamejs) | 1.2.7 | LGPL-3.0 | 独立 Web Worker 中的本地 MP3 编码 |

## 开发与构建依赖

| 依赖 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| vite | ^6.0.7 | MIT | 开发服务器与生产构建 |
| @vitejs/plugin-react | ^4.3.4 | MIT | React 快速刷新 |
| typescript | ^5.7.2 | Apache-2.0 | 类型检查 |
| @types/react / @types/react-dom | ^18.3.x | MIT | 类型声明 |

Playwright CLI（Apache-2.0）仅用于本地自动化验收测试，不属于运行时依赖。

## 音频素材

项目**没有**打包任何第三方采样、音色库或循环素材。全部声音由以下方式在浏览器中实时生成：

- 钢琴：FM + 加法合成 + 程序化击弦噪声
- 合成器 / 贝斯 / Pad / 电钢 / 拨弦 / 风琴：振荡器 + 滤波器 + ADSR 包络合成
- 鼓组：正弦扫频、噪声爆破与带通/高通滤波合成（808 / 909 / Acoustic 三种参数预设）
- 混响：程序化生成的指数衰减脉冲响应，不使用外部 IR 文件
- 节拍器、试听音：振荡器实时合成

因此不涉及采样版权问题。

## 图标与界面

所有图标均为项目内手写的 SVG 路径（`src/components/icons.tsx`）。界面只借鉴通用 DAW 的布局惯例（时间轴、轨道头、混音台推子等），未复制任何商业软件的图标、图片素材或界面文件。

## 浏览器 API

Web Audio API、OfflineAudioContext、MediaRecorder、Web MIDI API、IndexedDB 均为浏览器原生能力，无第三方 SDK。
