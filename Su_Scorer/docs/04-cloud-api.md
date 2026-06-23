# 云函数接口设计

## 通用约定

所有云函数返回：

```ts
type ApiResult<T> = {
  ok: boolean
  data?: T
  errorCode?: string
  message?: string
}
```

所有写接口必须：

- 从云函数上下文获取 openId。
- 校验参数。
- 校验用户权限。
- 使用事务或幂等控制。

## 错误码

```text
INVALID_PARAMS
UNAUTHORIZED
ROOM_NOT_FOUND
ROOM_NOT_PLAYING
ROOM_FULL
PLAYER_NOT_FOUND
CANNOT_SCORE_SELF
POINTS_INVALID
NOT_ROOM_OWNER
DUPLICATE_REQUEST
CONFLICT
INTERNAL_ERROR
```

## 1. login

获取当前用户 openId。

### 输入

```ts
{}
```

### 输出

```ts
{
  openId: string
}
```

## 2. createRoom

创建房间。

### 输入

```ts
{
  nickname: string
  avatarUrl?: string
  maxPlayers?: number
}
```

### 输出

```ts
{
  roomId: string
  roomCode: string
}
```

### 规则

- 创建者自动成为房主。
- 创建者初始分为 0。
- maxPlayers 默认 8。

## 3. joinRoom

加入房间。

### 输入

```ts
{
  roomId?: string
  roomCode?: string
  nickname: string
  avatarUrl?: string
}
```

### 输出

```ts
{
  roomId: string
  playerId: string
}
```

### 规则

- roomId 和 roomCode 至少传一个。
- 已加入过的用户直接返回。
- 房间满员时拒绝加入。
- 房间非 playing 时拒绝加入。

## 4. updateNickname

修改自己的昵称。

### 输入

```ts
{
  roomId: string
  nickname: string
}
```

### 输出

```ts
{
  success: true
}
```

### 规则

- 只能修改自己的昵称。
- 昵称不能为空。

## 5. addScore

给其他玩家加分。

### 输入

```ts
{
  roomId: string
  toOpenId: string
  points: number
  clientRequestId: string
}
```

### 输出

```ts
{
  logId: string
  seq: number
  fromScoreAfter: number
  toScoreAfter: number
}
```

### 规则

- fromOpenId 从云函数上下文获取。
- fromOpenId 不能等于 toOpenId。
- points 必须为正数。
- room 必须是 playing。
- from 和 to 都必须在房间内。
- 同一个 roomId + clientRequestId 只能成功一次。

### 事务步骤

```text
1. 查询 room。
2. 查询 from player。
3. 查询 to player。
4. 查询 clientRequestId 是否已存在。
5. 计算 fromScoreAfter 和 toScoreAfter。
6. 创建 score_logs。
7. 更新 from player score。
8. 更新 to player score。
9. 更新 room.updatedAt。
```

## 6. revokeLastScore

撤销最后一条有效流水。

### 输入

```ts
{
  roomId: string
}
```

### 输出

```ts
{
  revokedLogId: string
}
```

### 规则

- 只有房主可调用。
- 只允许撤销最后一条 revoked=false 的流水。
- 房间必须是 playing。
- 撤销后反向回滚双方分数。
- 原流水标记 revoked=true。

## 7. finishRoom

结束房间。

### 输入

```ts
{
  roomId: string
}
```

### 输出

```ts
{
  success: true
}
```

### 规则

- 只有房主可结束。
- 结束后不允许继续加分和撤销。

## 8. getRoomSnapshot

获取房间快照，用于首屏加载和 watch 降级。

### 输入

```ts
{
  roomId: string
  logLimit?: number
}
```

### 输出

```ts
{
  room: Room
  players: RoomPlayer[]
  logs: ScoreLog[]
}
```

### 规则

- 只能查看自己所在房间。
- logs 默认返回最新 50 条。
