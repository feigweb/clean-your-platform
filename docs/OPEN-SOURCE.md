# 开源检查表

审计时间：2026-12-13 · 版本 `0.3.0`。

## 结论

**可以开源。** 阻塞项（许可证、仓库、生成物、CI、贡献文档）已补齐；剩下的是发布时需要人工填的仓库地址与版权署名。

## 已经做了什么

| 项 | 状态 |
| --- | --- |
| 许可证 | MIT，见 [LICENSE](../LICENSE) |
| Git 仓库 | 已初始化 `main` 分支；`.gitignore` 覆盖依赖、构建产物、环境变量与 OS 垃圾 |
| 文本规范 | `.gitattributes`（LF、二进制标记）+ `.editorconfig` |
| 生成物 | `build/`、`dist/`、`node_modules/` 不入库，由脚本重建 |
| CI | GitHub Actions：Node 20 / 22 跑 87 项测试 + 打包，产物上传 artifact |
| 协作文档 | [CONTRIBUTING](../CONTRIBUTING.md)、[SECURITY](../SECURITY.md)、[CODE_OF_CONDUCT](../CODE_OF_CONDUCT.md)、[CHANGELOG](../CHANGELOG.md) |
| 社区模板 | issue 表单（Bug / 功能）、PR 模板、Dependabot |
| README | 中英摘要、安装、能力矩阵、隐私、已知限制、参与与许可 |
| 元数据 | `package.json` 补 license / engines / keywords；manifest 补 author |
| 代码卫生 | 无硬编码 Key、无个人绝对路径、无 TODO/FIXME；测试 87 项 |

## 发布前需要人工确认

1. **仓库地址**：已发布到 <https://github.com/feigweb/clean-your-platform>，README 与 `package.json` 已指向该地址；fork 后替换成自己的 URL。
2. **版权署名**：`LICENSE` 现在写的是 "Clean Your Platform contributors"；要署个人或组织名就改这一行，并同步 manifest 的 `author`。
3. **平台商标**：X / Bilibili / Discord / Reddit / YouTube / TikTok / 小红书只用于说明兼容性，不暗示官方关系；商店名称与描述避免让人误以为是官方客户端。
4. **GitHub 设置**：填 description 与 topics（`browser-extension`、`content-filter`、`adblock`、`byok`）；开启 **Private vulnerability reporting**；给 `main` 加分支保护；Actions 权限保持只读。
5. **Release**：打 `v0.3.0` tag，附 CHANGELOG 段落与 CI 产出的 `dist/*.zip`；Chrome 商店需要的截图在 `docs/shots/`。
6. **隐私说明**：如果上架商店，把 README 的「隐私」一节改写成商店要求的隐私政策（无遥测、Key 本机、模糊文本才外发）。

## 发布命令

```bash
git add -A
git commit -m "chore: initial public release v0.3.0"
git remote add origin git@github.com:<owner>/clean-your-platform.git
git push -u origin main
git tag v0.3.0 && git push --tags
```

## 没有私有部分

没有服务端、没有遥测、没有私有依赖。唯一的网络出口是用户自己配置的模型端点，且只在开启模型识别时使用。构建产物（`dist/`、`build/`）不入库，由脚本重新生成。开源版本只维护 Chrome / Edge 路线。
