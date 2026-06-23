# 系统架构设计

## 1. 架构目标

系统按多人实时房间计分设计，必须满足：

- 数据一致。
- 权限清晰。
- 房间隔离。
- 可追溯。
- 后续可以支撑大规模使用。

## 2. 总体架构

```text
微信小程序前端
  |
  | 调用云函数
  v
CloudBase 云函数层
  |
  | 原子写入 / 事务
  v
CloudBase 云数据库
  |
  | watch 实时推送
  v
房间内所有客户端
```

## 3. 模块划分

### 前端模块

建议目录：

```text
src/
  pages/
    home/
    room/
    settlement/
  components/
    PlayerCard/
    ScoreInputDialog/
    ScoreLogList/
    SettlementList/
  services/
    roomService.ts
    scoreService.ts
    userService.ts
  stores/
    roomStore.ts
    userStore.ts
  utils/
    settlement.ts
    format.ts
```

职责：

- 页面只负责 UI 和用户交互。
- services 只负责调用云函数。
- stores 负责页面状态。
- utils 放纯函数，不访问网络和数据库。

### 云函数模块

建议目录：

```text
cloudfunctions/
  login/
  createRoom/
  joinRoom/
  updateNickname/
  addScore/
  revokeLastScore/
  finishRoom/
  getRoomSnapshot/
```

职责：

- 所有写操作走云函数。
- 云函数负责鉴权、参数校验、并发控制和事务。
- 前端不得直接写玩家分数。

### 数据库模块

集合：

- rooms
- room_players
- score_logs
- room_events

说明：

- rooms 存房间主状态。
- room_players 存玩家当前分数。
- score_logs 存计分流水。
- room_events 可用于审计和后续运营分析。

## 4. 权限边界

### 前端权限

前端可以：

- 读取自己所在房间的数据。
- 调用云函数发起操作。

前端不可以：

- 直接修改 score。
- 直接删除流水。
- 直接结束非自己创建的房间。

### 云函数权限

云函数负责：

- 判断 openId。
- 判断用户是否在房间内。
- 判断房间状态。
- 判断是否房主。
- 使用事务修改分数和流水。

## 5. 实时同步方案

### 主方案：数据库 watch

房间页打开后监听：

- 当前 room 文档。
- 当前 roomId 下的 room_players。
- 当前 roomId 下的 score_logs。

收到变更后更新本地 store。

### 降级方案：轮询

如果 watch 失败：

- 每 3 秒调用 getRoomSnapshot。
- 页面隐藏时停止轮询。
- 页面显示时立即刷新一次。

## 6. 一致性设计

### 计分操作必须原子化

addScore 必须在一个事务里完成：

1. 校验房间 playing。
2. 校验 from 玩家存在。
3. 校验 to 玩家存在。
4. 校验 from != to。
5. 校验 points > 0。
6. 写 score_logs。
7. from.score -= points。
8. to.score += points。
9. 更新 room.updatedAt。

任一步失败，整个事务回滚。

### 幂等控制

前端每次提交生成 clientRequestId。

云函数检查：

- 同一个 roomId + clientRequestId 只能成功一次。

这样可以防止重复点击、网络重试造成重复记账。

## 7. 扩展设计

### 大规模使用时的关键点

- 所有查询必须带 roomId。
- score_logs 按 roomId + createdAt 建索引。
- 房间结束后停止 watch。
- 历史流水分页加载。
- 老房间归档，减少热数据扫描。

### 后续可扩展功能

- 房间密码。
- 房主转让。
- 踢人。
- 多赢家多输家结算。
- 牌局模板。
- 支付二维码绑定。
- 个人战绩统计。
- 企业/俱乐部房间。

## 8. 不建议的实现方式

不建议：

- 把所有逻辑写在一个页面文件。
- 前端直接更新数据库分数。
- 每次刷新全量拉取所有历史流水。
- 删除历史流水。
- 不做幂等控制。
- 不做权限判断。

这些做法短期能跑，后期会在多人并发、纠纷追溯和规模扩展时出问题。
