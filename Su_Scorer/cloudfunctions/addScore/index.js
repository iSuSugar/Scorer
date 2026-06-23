const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const MAX_POINTS = 100000

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

function roundScore(value) {
  return Math.round(Number(value) * 100) / 100
}

async function addRoomEvent(transaction, data) {
  try {
    await transaction.collection('room_events').add({ data })
  } catch (error) {
    console.warn('room_events write skipped:', error.message || error)
  }
}

exports.main = async (event) => {
  const fromOpenId = cloud.getWXContext().OPENID
  const roomId = String(event.roomId || '')
  const toOpenId = String(event.toOpenId || '')
  const points = roundScore(event.points)
  const clientRequestId = String(event.clientRequestId || '')
  const timestamp = Date.now()

  if (!fromOpenId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId || !toOpenId || !clientRequestId) return failure('INVALID_PARAMS', 'roomId, toOpenId and clientRequestId required')
  if (fromOpenId === toOpenId) return failure('CANNOT_SCORE_SELF', 'cannot score self')
  if (isNaN(points) || points <= 0) return failure('POINTS_INVALID', 'points must be positive')
  if (points > MAX_POINTS) return failure('POINTS_EXCEED_LIMIT', `points must be <= ${MAX_POINTS}`)

  try {
    const result = await db.runTransaction(async (transaction) => {
      const duplicatedRes = await transaction.collection('score_logs').where({
        roomId,
        clientRequestId
      }).limit(1).get()
      if (duplicatedRes.data.length > 0) {
        const log = duplicatedRes.data[0]
        return {
          logId: log._id,
          seq: log.seq,
          fromScoreAfter: log.fromScoreAfter,
          toScoreAfter: log.toScoreAfter,
          duplicated: true
        }
      }

      const roomRes = await transaction.collection('rooms').doc(roomId).get()
      const room = roomRes.data
      if (!room) throw new Error('ROOM_NOT_FOUND')
      if (room.status !== 'playing') throw new Error('ROOM_NOT_PLAYING')

      const fromRes = await transaction.collection('room_players').where({
        roomId,
        openId: fromOpenId,
        status: 'active'
      }).limit(1).get()
      const toRes = await transaction.collection('room_players').where({
        roomId,
        openId: toOpenId,
        status: 'active'
      }).limit(1).get()

      if (fromRes.data.length === 0 || toRes.data.length === 0) {
        throw new Error('PLAYER_NOT_FOUND')
      }

      const fromPlayer = fromRes.data[0]
      const toPlayer = toRes.data[0]
      const seq = Number(room.scoreSeq || 0) + 1
      const fromScoreAfter = roundScore(Number(fromPlayer.score || 0) - points)
      const toScoreAfter = roundScore(Number(toPlayer.score || 0) + points)

      const logRes = await transaction.collection('score_logs').add({
        data: {
          roomId,
          seq,
          fromOpenId,
          toOpenId,
          points,
          fromDelta: -points,
          toDelta: points,
          fromScoreAfter,
          toScoreAfter,
          clientRequestId,
          revoked: false,
          createdAt: timestamp
        }
      })

      await transaction.collection('room_players').doc(fromPlayer._id).update({
        data: {
          score: _.inc(-points),
          updatedAt: timestamp
        }
      })
      await transaction.collection('room_players').doc(toPlayer._id).update({
        data: {
          score: _.inc(points),
          updatedAt: timestamp
        }
      })
      await transaction.collection('rooms').doc(roomId).update({
        data: {
          scoreSeq: _.inc(1),
          updatedAt: timestamp
        }
      })
      await addRoomEvent(transaction, {
        roomId,
        type: 'score_added',
        actorOpenId: fromOpenId,
        payload: { toOpenId, points, logId: logRes._id, seq },
        createdAt: timestamp
      })

      return {
        logId: logRes._id,
        seq,
        fromScoreAfter,
        toScoreAfter,
        duplicated: false
      }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
