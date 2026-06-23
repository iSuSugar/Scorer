const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const HISTORY_LIMIT = 10

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

async function getAllPlayerHistory(openId) {
  const all = []
  const pageSize = 100
  let skip = 0

  while (true) {
    const res = await db.collection('room_players').where({
      openId
    }).orderBy('updatedAt', 'desc').skip(skip).limit(pageSize).get()

    all.push(...res.data)
    if (res.data.length < pageSize) break
    skip += pageSize
  }

  return all
}

async function removeOldHistoryForUser(openId, oldRoomIds) {
  for (const roomId of oldRoomIds) {
    await db.collection('room_players').where({
      openId,
      roomId
    }).remove()

    const remainingPlayers = await db.collection('room_players').where({
      roomId
    }).limit(1).get()

    if (remainingPlayers.data.length === 0) {
      await db.collection('score_logs').where({ roomId }).remove()
      await db.collection('rooms').doc(roomId).remove()
    }
  }
}

async function canPrunePlayerHistory(player) {
  try {
    const roomRes = await db.collection('rooms').doc(player.roomId).get()
    const room = roomRes.data
    if (!room) return true
    return !(player.status === 'active' && room.status === 'playing')
  } catch (error) {
    return true
  }
}

exports.main = async (event) => {
  const openId = cloud.getWXContext().OPENID
  const limit = Math.min(Number(event.limit || HISTORY_LIMIT), HISTORY_LIMIT)

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')

  try {
    const playerHistory = await getAllPlayerHistory(openId)
    const seenRoomIds = new Set()
    const uniquePlayers = []

    for (const player of playerHistory) {
      if (seenRoomIds.has(player.roomId)) continue
      seenRoomIds.add(player.roomId)
      uniquePlayers.push(player)
    }

    const keptPlayers = []
    const oldRoomIds = []

    for (const player of uniquePlayers) {
      if (keptPlayers.length < limit) {
        keptPlayers.push(player)
      } else if (await canPrunePlayerHistory(player)) {
        oldRoomIds.push(player.roomId)
      }
    }

    if (oldRoomIds.length > 0) {
      await removeOldHistoryForUser(openId, oldRoomIds)
    }

    const items = []
    for (const player of keptPlayers) {
      const roomRes = await db.collection('rooms').doc(player.roomId).get()
      const room = roomRes.data
      if (!room) continue
      items.push({
        roomId: player.roomId,
        roomName: room.name || room.roomCode || player.roomId,
        roomCode: room.roomCode || '',
        roomStatus: room.status,
        playerStatus: player.status,
        myScore: Number(player.score || 0),
        playerCount: Number(room.playerCount || 0),
        isOwner: room.ownerOpenId === openId,
        createdAt: room.createdAt || player.joinedAt,
        updatedAt: room.updatedAt || player.updatedAt
      })
    }

    return success({ rooms: items, prunedCount: oldRoomIds.length })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'getMyRoomHistory failed')
  }
}
