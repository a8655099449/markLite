# 贡献指南 (Contributing to MarkLite)

感谢你关注并参与 **MarkLite** 开源项目！为了保持「极简体验」与「`< 2 MB` 超轻量体积」的核心设计目标，提交代码前请参考以下原则：

## 1. 核心架构约束

- **严控前端包体积**：禁止引入重型富文本框架、大型 UI 组件库或体积庞大的第三方解析库。前端静态产物 Gzip 后应始终保持在 `350 KB` 以内（可通过 `npm run pack:doctor` 检查）。
- **克制的界面设计**：坚持单顶栏极简写作画布，不增加多排悬浮格式工具栏或干扰写作注意力的装饰元素；低频配置项统一收纳进「偏好设置」（`Ctrl/Cmd + ,`）。
- **安全默认原则**：所有 Markdown 渲染与导出逻辑必须通过 AST Token 渲染与 `sanitizeUrl` 校验，禁止使用 `dangerouslySetInnerHTML` 注入未转义内容。

## 2. 提交 Pull Request 前的检查

在提交 PR 之前，请在项目根目录运行以下命令并确保全部通过：

```bash
# 类型检查
npm run lint

# 核心逻辑单元测试
npx tsx --test src/utils/markdown.test.ts src/utils/updater.test.ts

# 生产构建与体积检查
npm run pack:doctor
```

## 3. 开源许可

提交代码即表示你同意所贡献的代码按照本项目的 [MIT License](./LICENSE) 开源授权发布。
