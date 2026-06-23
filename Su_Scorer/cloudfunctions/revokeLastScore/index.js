const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

async function addRoomEvent(transaction, data) {
  try {
    await transaction.collection('room_events').add({ data })
  } catch (error) {
    console.warn('room_events write skipped:', error.message || error)
  }
}

exports.main = async (event) => {
  const openId = cloud.getWXContext().OPENID
  const roomId = String(event.roomId || '')
  const timestamp = Date.now()

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId) return failure('INVALID_PARAMS', 'roomId required')

  try {
    const result = await db.runTransaction(async (transaction) => {
      const roomRes = await transaction.collection('rooms').doc(roomId).get()
      const room = roomRes.data
      if (!room) throw new Error('ROOM_NOT_FOUND')
      if (room.status !== 'playing') throw new Error('ROOM_NOT_PLAYING')
      if (room.ownerOpenId !== openId) throw new Error('NOT_ROOM_OWNER')

      const logRes = await transaction.collection('score_logs').where({
        roomId,
        revoked: false
      }).orderBy('seq', 'desc').limit(1).get()

      if (logRes.data.length === 0) throw new Error('SCORE_LOG_NOT_FOUND')
      const log = logRes.data[0]

      const fromRes = await transaction.collection('room_players').where({
        roomId,
        openId: log.fromOpenId
      }).limit(1).get()
      const toRes = await transaction.collection('room_players').where({
        roomId,
        openId: log.toOpenId
      }).limit(1).get()

      if (fromRes.data.length === 0 || toRes.data.length === 0) {
        throw new Error('PLAYER_NOT_FOUND')
      }

      await transaction.collection('score_logs').doc(log._id).update({
        data: {
          revoked: true,
          revokedBy: openId,
          revokedAt: timestamp
        }
      })
      await transaction.collection('room_players').doc(fromRes.data[0]._id).update({
        data: {
          score: _.inc(Number(log.points)),
          updatedAt: timestamp
        }
      })
      await transaction.collection('room_players').doc(toRes.data[0]._id).update({
        data: {
          score: _.inc(-Number(log.points)),
          updatedAt: timestamp
        }
      })
      await transaction.collection('rooms').doc(roomId).update({
        data: {
          updatedAt: timestamp
        }
      })
      await addRoomEvent(transaction, {
        roomId,
        type: 'score_revoked',
        actorOpenId: openId,
        payload: { logId: log._id, seq: log.seq },
        createdAt: timestamp
      })

      return { revokedLogId: log._id }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
