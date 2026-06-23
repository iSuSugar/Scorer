const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

async function removeRoomIfOrphan(roomId) {
  const remainingPlayers = await db.collection('room_players').where({ roomId }).limit(1).get()
  if (remainingPlayers.data.length > 0) {
    return false
  }

  await db.collection('score_logs').where({ roomId }).remove()
  try {
    await db.collection('room_events').where({ roomId }).remove()
  } catch (error) {
    console.warn('room_events cleanup skipped:', error.message || error)
  }
  await db.collection('rooms').doc(roomId).remove()
  return true
}

exports.main = async (event) => {
  const openId = cloud.getWXContext().OPENID
  const roomId = String(event.roomId || '')

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId) return failure('INVALID_PARAMS', 'roomId required')

  try {
    const playerRes = await db.collection('room_players').where({
      roomId,
      openId
    }).limit(100).get()

    if (playerRes.data.length === 0) {
      return success({ deletedPlayerRecords: 0, roomDeleted: await removeRoomIfOrphan(roomId) })
    }

    const roomRes = await db.collection('rooms').doc(roomId).get()
    const room = roomRes.data
    const hasActivePlayingPlayer = room && room.status === 'playing' && playerRes.data.some((player) => player.status === 'active')
    if (hasActivePlayingPlayer) {
      return failure('ACTIVE_ROOM_CANNOT_DELETE', '当前房间仍在进行中，请先退出房间后再删除历史记录')
    }

    for (const player of playerRes.data) {
      await db.collection('room_players').doc(player._id).remove()
    }

    const roomDeleted = await removeRoomIfOrphan(roomId)
    return success({ deletedPlayerRecords: playerRes.data.length, roomDeleted })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'deleteRoomHistory failed')
  }
}
