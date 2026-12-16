# 可可影视插件（MyDouyin / hghub-kkys）

可可影视（kkys14.com）的 MyDouyin 插件，基于官方 moejs 插件规范。包含首页推荐、分类筛选、详情、剧集列表、取流播放、搜索与联想。

## 当前版本

- **版本**：1.6.0
- **插件 ID**：`hghub-kkys`
- **入口文件**：`plugin.ts`
- **目标站点**：https://www.kkys14.com

## 功能

- 首页推荐：电影 / 连续剧 / 动漫 / 综艺纪录 / 短剧 五个分段
- 分类频道：电影 / 连续剧 / 动漫 / 综艺纪录 / 短剧 / 今日更新 / 推荐专题 / 排行榜
- 筛选维度：频道 / 类型 / 地区 / 年份 / 排序
- 详情、分集列表、取流播放（m3u8 / mp4）
- 搜索与输入联想

站点带 `cdndefend` JS 质询（SHA1 nonce），插件内置纯 JS 求解器，首次访问自动求解并缓存 Cookie。

## 安装方法

1. 下载本仓库：点右上角绿色 **Code** → **Download ZIP**，或 `git clone`。
2. 解压后进入仓库，把里面的 **`hghub-kkys`** 整个文件夹复制到 MyDouyin 的插件目录：

   | 系统 | 插件目录 |
   |------|----------|
   | Windows | `%AppData%\Douyin\plugins\` |
   | macOS | `~/Library/Application Support/Douyin/plugins/` |
   | Linux | `~/.config/Douyin/plugins/` |

   最终路径应为：`<插件目录>\hghub-kkys\manifest.json` 和 `plugin.ts`。
3. 重启 MyDouyin，在插件列表启用「可可影视」。

> 插件目录若不存在请先创建；文件名与目录名不要改，`manifest.json` 的 `entry` 指向 `plugin.ts`。

## 目录结构

```
.
├── README.md
└── hghub-kkys/
    ├── manifest.json   # 插件配置：频道、筛选面板、网络策略
    └── plugin.ts       # 全部源码：质询求解、解析、取流、搜索
```

## 验证（可选，官方 CLI）

在 MyDouyin 可执行文件目录运行：

```bash
MyDouyin.exe plugin verify hghub-kkys --probe
```

看到 `PASS hghub-kkys` 即表示插件被正确识别。

## 注意事项

- 站点偶有 CDN 质询与网络波动，插件做了 Cookie 缓存与 3 次重试。
- 播放地址由站点播放页动态生成（`playSource.src`），带签名与时效，取流失败时会带出诊断信息。
- 本项目仅供个人学习与备份使用，请遵守站点服务条款与当地法律法规。
