# REST API 文档

本文档介绍 plugin-moments 提供的公共 REST API。

> **在线查看完整 Swagger 文档**：访问 [Swagger Editor](https://editor.swagger.io/)，点击左上角 **File → Import URL**，输入以下地址即可：

```
https://raw.githubusercontent.com/halo-sigs/plugin-moments/refs/heads/main/api-docs/openapi/v3_0/momentsApi.json
```

## 公共 API（匿名可访问）

此插件提供了一组公共、匿名、只读的 JSON API，位于 `api.moment.halo.run/v1alpha1`，方便使用 React / Vue / Svelte 等前端框架构建客户端渲染瞬间列表的主题使用。

### 端点列表

| 端点 | 方法 | 说明 |
| ---- | ---- | ---- |
| `/apis/api.moment.halo.run/v1alpha1/moments` | `GET` | 分页列出瞬间，支持 `page`、`size`、`tag`、`ownerName`、`startDate`、`endDate`、`sort` 查询参数 |
| `/apis/api.moment.halo.run/v1alpha1/moments/{name}` | `GET` | 根据 `metadata.name` 获取单个瞬间详情 |

### 查询瞬间列表

`/apis/api.moment.halo.run/v1alpha1/moments`

**参数**：

| 参数 | 类型 | 说明 |
| ---- | ---- | ---- |
| `page` | `int` | 分页页码，从 1 开始 |
| `size` | `int` | 分页条数 |
| `tag` | `string` | 标签名称，用于筛选 |
| `ownerName` | `string` | 创建者用户名 name |
| `startDate` | `string` | 开始时间，通过时间区间筛选发布时间 |
| `endDate` | `string` | 结束时间 |
| `sort` | `string[]` | 排序字段，格式为 `字段名,排序方式`，排序方式可选值为 `asc` 或 `desc`，如 `spec.releaseTime,desc` |

**返回值类型**：`ListResult<MomentVo>`

未指定 `sort` 时，先列出置顶瞬间，置顶和未置顶的瞬间各自按发布时间倒序排列，再分页。`spec.pinned` 为 `true` 表示置顶，旧数据缺少该字段时视为未置顶。

每条记录的心情与天气位于 `items[i].spec.emotion`，字段结构见[心情与天气字段](#心情与天气字段)。

### 查询瞬间详情

`/apis/api.moment.halo.run/v1alpha1/moments/{name}`

**参数**：

| 参数 | 类型 | 说明 |
| ---- | ---- | ---- |
| `name` | `string` | 瞬间的唯一标识 name |

**返回值类型**：`MomentVo`

心情与天气位于 `spec.emotion`，与 Finder API 和列表中单条记录的结构一致。

### 心情与天气字段

`spec.emotion` 是可选对象，未填写时可能缺失或为 `null`，对象内的各字段也均为可选。客户端需兼容旧瞬间、仅填写心情、部分获取成功，以及用户清除心情、天气和位置的情况。

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `mood` | `string` | 用户选择的心情，如 `😌 平静`，最长 32 个字符 |
| `location` | `string` | 城市或地区名称，最长 100 个字符；不包含经纬度 |
| `weather` | `string` | 保存时的天气文本，如 `晴 · 22°C`，最长 64 个字符；也可手动填写 |
| `weatherSource` | `string` | 自动获取的天气来源，目前为 `open-meteo`；手动填写或修改天气时可省略 |

详情响应示例（节选）：

```json
{
    "metadata": {
        "name": "moment-example"
    },
    "spec": {
        "content": {
            "raw": "<p>散步之后，心情慢慢平静下来。</p>",
            "html": "<p>散步之后，心情慢慢平静下来。</p>",
            "medium": []
        },
        "owner": "admin",
        "visible": "PUBLIC",
        "emotion": {
            "mood": "😌 平静",
            "location": "杭州市",
            "weather": "晴 · 22°C",
            "weatherSource": "open-meteo"
        }
    }
}
```

请求示例：

```javascript
const response = await fetch("/apis/api.moment.halo.run/v1alpha1/moments?page=1&size=10");
if (!response.ok) {
    throw new Error("获取瞬间失败");
}
const result = await response.json();
for (const moment of result.items) {
    const emotion = moment.spec.emotion;
    console.log({
        name: moment.metadata.name,
        mood: emotion?.mood ?? "",
        location: emotion?.location ?? "",
        weather: emotion?.weather ?? ""
    });
}
```

这些字段保存的是用户记录时的快照，查询接口不会重新定位或请求天气服务，也不会返回精确坐标。公开查询继续遵循瞬间的可见性、审核及删除状态规则。公共 API 仅提供读取；创建、修改和清除心情、天气和位置需通过具备权限的 Console 或个人中心接口保存 `spec.emotion`。

模板和 Finder 调用示例见[主题 API 文档](./theme-api.md#心情与天气)。

### 后续字段

列表和详情继续使用原有接口，追加的后续位于 `spec.followUps`（列表中为 `items[i].spec.followUps`），无需单独请求。未追加时此字段可能缺失、为 `null` 或为空数组。

```json
{
    "followUps": [
        {
            "id": "server-generated-id",
            "content": "活动已结束，感谢大家参与。",
            "html": "<p>活动已结束，感谢大家参与。</p>",
            "createdAt": "2026-11-06T08:00:00Z"
        }
    ]
}
```

数组按追加顺序排列。`id` 由服务器生成，`createdAt` 为可调整的后续发布时间（ISO 8601），`html` 为富文本 HTML 内容（旧纯文本记录该字段为空），`content` 为纯文本内容（提交 `html` 时由服务端自动提取）。原文和发布时间继续从 `spec.content`、`spec.releaseTime` 读取；客户端展示后续时若有 `html` 可按富文本渲染，无 `html` 时按纯文本转义展示。

## 追加后续

追加操作需要登录及对应权限，公共只读 API 和 Finder 均不会开放匿名写入。

| 端点 | 方法 | 权限 |
| ---- | ---- | ---- |
| `/apis/console.api.moment.halo.run/v1alpha1/moments/{name}/follow-ups` | `POST` | 瞬间管理权限（可对任意未删除瞬间追加） |
| `/apis/uc.api.moment.halo.run/v1alpha1/moments/{name}/follow-ups` | `POST` | 个人中心瞬间发布权限，且必须是该瞬间作者 |

请求头为 `Content-Type: application/json`，可提交富文本 `html` 或纯文本 `content`：

```json
{
    "html": "<p>活动已结束，感谢大家参与。</p>"
}
```

提交 `html` 时服务端会先执行安全 HTML 白名单净化（过滤脚本、内联事件和危险协议，保留常用富文本、标签链接、内嵌媒体与超链接卡片），净化后需包含非空文字或受支持的非文本块节点且不超过 65535 个字符，服务端会自动提取纯文本写入 `content`；仅提交纯文本 `content` 时去除首尾空白后须为 1～1000 个字符。每条瞬间最多追加 100 条。`createdAt` 为可选的 ISO 8601 发布时间，不传或传 `null` 时使用当前时间，不能晚于当前时间。不要传入 `id`，记录编号始终由服务器生成。成功返回 `200` 和更新后的 `Moment`，后续位于 `spec.followUps`。

错误状态：未登录返回 `401`（或进入 Halo 登录流程）；无发布/管理权限返回 `403`；瞬间不存在、已删除，或个人中心请求目标属于他人返回 `404`；内容为空、过长或后续达到上限返回 `400`；并发更新重试耗尽返回 `409`。

发生版本冲突时，服务器会重新读取最新瞬间并最多重试 3 次，保留其他并发写入的后续。重试后仍冲突会返回 `409`，客户端可保留草稿并提示用户重试。

追加只更新后续列表并同步后续正文中的 `#标签` 到 `spec.tags`，不修改原文、发布时间、可见性或心情与天气。没有免审核权限的个人中心用户追加后，整条瞬间会重新进入审核；已有审核未通过的内容不会因追加而自动获准公开。普通个人中心编辑接口会保留已有后续及其标签，不能用完整替换 `spec` 的方式覆盖这些记录。

## 编辑和删除后续

在上面的追加接口路径后加上 `/{followUpId}`，使用后续记录的 `id` 定位目标。Console 端具备「瞬间管理」权限即可操作任意未删除瞬间的后续；个人中心要求当前用户是瞬间作者。

| 方法 | 用途 | Console 权限 | 个人中心权限 |
| ---- | ---- | ---- | ---- |
| `PATCH` | 编辑内容或发布时间 | 瞬间管理 | 允许发布自己的瞬间 |
| `DELETE` | 删除单条后续 | 瞬间管理 | 允许删除自己的瞬间 |

`PATCH` 至少提交 `html`、`content` 或 `createdAt` 中的一个字段。省略的字段保留原值。以下请求同时修改内容与发布时间：

```json
{
    "html": "<p>活动已结束，照片已上传。</p>",
    "createdAt": "2026-11-06T09:30:00+08:00"
}
```

内容校验与追加相同。发布时间不能晚于当前时间。无有效字段、内容不符合要求或时间无效时返回 `400`。编辑保留记录 ID 和追加顺序，审核规则与追加相同。`DELETE` 无需请求体，保留当前审核状态。

成功返回 `200` 和更新后的 `Moment`。两种操作均保留原瞬间的内容、发布时间和其他后续。目标后续不存在时返回 `404`，其余权限和并发错误与追加相同。

主题展示和 Finder 示例见[后续](./theme-api.md#后续)。
