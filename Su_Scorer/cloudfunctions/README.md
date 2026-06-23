# CloudBase 云函数说明

本目录使用微信云开发 CloudBase 云函数模型，函数代码依赖 `wx-server-sdk`。

## 函数列表

- `login`：返回当前用户 openId。
- `createRoom`：创建房间，房主自动加入。
- `joinRoom`：扫码或房间码加入房间。
- `updateNickname`：修改自己的房间昵称。
- `updateRoomName`：房主修改房间名称。
- `addScore`：给其他玩家加分，自己扣同等分数。
- `revokeLastScore`：房主撤销最后一条有效流水。
- `finishRoom`：房主结束房间。
- `getRoomSnapshot`：拉取房间、玩家、流水快照。
- `leaveRoom`：玩家主动退出房间，历史和清算仍保留。
- `kickPlayer`：房主将普通玩家移出房间。
- `getMyActiveRoom`：获取当前仍 active 的进行中房间。
- `getMyRoomHistory`：获取用户参与过的历史房间。
- `getRoomQrCode`：生成房间小程序码，扫码进入该房间。

## 部署前置

1. 在微信开发者工具中开通云开发环境。
2. 将 `manifest.json` 和小程序项目配置里的 `touristappid` 换成真实 `wx...` AppID。
3. 逐个上传并部署 `cloudfunctions/*` 云函数。
4. 创建数据库集合：
   - `rooms`
   - `room_players`
   - `score_logs`
- `room_events`
5. 按项目根目录 `database.indexes.json` 创建索引。

## 写操作原则

前端不得直接更新数据库分数。

所有关键写操作都必须走云函数：

- 加分
- 撤销
- 结束房间
- 加入房间

`addScore` 和 `revokeLastScore` 已使用事务，确保流水和双方分数一起成功或一起失败。
