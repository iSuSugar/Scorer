const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

exports.main = async () => {
  const openId = cloud.getWXContext().OPENID
  if (!openId) return failure('UNAUTHORIZED', 'missing openId')

  try {
    const playerRes = await db.collection('room_players').where({
      openId,
      status: 'active'
    }).orderBy('updatedAt', 'desc').limit(10).get()

    const seenRoomIds = new Set()
    for (const player of playerRes.data) {
      if (seenRoomIds.has(player.roomId)) continue
      seenRoomIds.add(player.roomId)

      const roomRes = await db.collection('rooms').doc(player.roomId).get()
      const room = roomRes.data
      if (room && room.status === 'playing') {
        return success({ room, player })
      }
    }

    return success({ room: null, player: null })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'getMyActiveRoom failed')
  }
}
