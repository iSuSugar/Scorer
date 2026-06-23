const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

exports.main = async (event) => {
  const openId = cloud.getWXContext().OPENID
  const roomId = String(event.roomId || '')
  const logLimit = Math.min(Number(event.logLimit || 50), 200)

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId) return failure('INVALID_PARAMS', 'roomId required')

  try {
    const memberRes = await db.collection('room_players').where({ roomId, openId }).limit(1).get()
    if (memberRes.data.length === 0) return failure('UNAUTHORIZED', 'not room member')

    const roomRes = await db.collection('rooms').doc(roomId).get()
    const playersRes = await db.collection('room_players').where({
      roomId
    }).orderBy('joinedAt', 'asc').get()
    const logsRes = await db.collection('score_logs').where({
      roomId
    }).orderBy('seq', 'desc').limit(logLimit).get()

    const playerMap = new Map()
    for (const player of playersRes.data) {
      const current = playerMap.get(player.openId)
      if (!current || Number(player.updatedAt || 0) >= Number(current.updatedAt || 0)) {
        playerMap.set(player.openId, player)
      }
    }

    return success({
      room: roomRes.data,
      players: Array.from(playerMap.values()).sort((a, b) => Number(a.joinedAt || 0) - Number(b.joinedAt || 0)),
      logs: logsRes.data
    })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'getRoomSnapshot failed')
  }
}
