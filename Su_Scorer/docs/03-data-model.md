# 数据模型设计

## 1. rooms

房间主表。

```ts
type Room = {
  _id: string
  roomCode: string
  ownerOpenId: string
  status: 'playing' | 'finished' | 'closed'
  maxPlayers: number
  playerCount: number
  createdAt: number
  updatedAt: number
  finishedAt?: number
}
```

### 字段说明

- `_id`：数据库主键。
- `roomCode`：短房间码，用于扫码或手动输入。
- `ownerOpenId`：房主 openId。
- `status`：房间状态。
- `maxPlayers`：MVP 默认 8。
- `playerCount`：当前玩家数。

### 索引

- roomCode 唯一索引。
- ownerOpenId + createdAt。
- status + updatedAt。

## 2. room_players

房间玩家表。

```ts
type RoomPlayer = {
  _id: string
  roomId: string
  openId: string
  nickname: string
  avatarUrl: string
  score: number
  role: 'owner' | 'player'
  status: 'active' | 'left'
  joinedAt: number
  updatedAt: number
}
```

### 约束

- roomId + openId 唯一。
- score 只能由云函数修改。
- 已产生流水的玩家不建议物理删除。

### 索引

- roomId + score。
- roomId + joinedAt。
- roomId + openId 唯一索引。

## 3. score_logs

计分流水表。

```ts
type ScoreLog = {
  _id: string
  roomId: string
  seq: number
  fromOpenId: string
  toOpenId: string
  points: number
  fromDelta: number
  toDelta: number
  fromScoreAfter: number
  toScoreAfter: number
  clientRequestId: string
  revoked: boolean
  revokedBy?: string
  revokedAt?: number
  createdAt: number
}
```

### 规则

- points 必须大于 0。
- fromDelta 永远等于 -points。
- toDelta 永远等于 points。
- revoked 表示该流水已撤销。
- 撤销不删除流水。

### 索引

- roomId + seq。
- roomId + createdAt。
- roomId + clientRequestId 唯一索引。

## 4. room_events

房间事件表，用于审计。

```ts
type RoomEvent = {
  _id: string
  roomId: string
  type:
    | 'room_created'
    | 'player_joined'
    | 'nickname_updated'
    | 'score_added'
    | 'score_revoked'
    | 'room_finished'
  actorOpenId: string
  payload: Record<string, unknown>
  createdAt: number
}
```

MVP 可以先写关键事件：

- room_created
- player_joined
- score_added
- score_revoked
- room_finished

## 5. 房间状态机

```text
playing -> finished
playing -> closed
finished -> closed
```

### playing

允许：

- 加入房间。
- 修改昵称。
- 加分。
- 撤销最后一条流水。
- 结束房间。

### finished

允许：

- 查看历史。
- 查看清算。

不允许：

- 加入房间。
- 加分。
- 撤销。

### closed

用于归档或后台清理。

## 6. 分数一致性

任意房间必须满足：

```text
sum(room_players.score where status='active') = 0
```

如果出现不等于 0，说明存在严重数据错误，需要后台修复。

## 7. 清算数据

清算结果不必落库，可以由前端或云函数根据 room_players 实时计算。

```ts
type SettlementItem = {
  fromOpenId: string
  toOpenId: string
  amount: number
}
```

规则：

- 负分玩家付款。
- 正分玩家收款。
- 0 分玩家不参与。
- 最终所有 amount 总和等于所有正分总和。
