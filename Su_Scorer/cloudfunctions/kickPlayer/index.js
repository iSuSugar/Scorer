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
  const targetOpenId = String(event.targetOpenId || '')
  const timestamp = Date.now()

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId || !targetOpenId) return failure('INVALID_PARAMS', 'roomId and targetOpenId required')
  if (openId === targetOpenId) return failure('INVALID_PARAMS', 'cannot kick self')

  try {
    const result = await db.runTransaction(async (transaction) => {
      const roomRes = await transaction.collection('rooms').doc(roomId).get()
      const room = roomRes.data
      if (!room) throw new Error('ROOM_NOT_FOUND')
      if (room.status !== 'playing') throw new Error('ROOM_NOT_PLAYING')
      if (room.ownerOpenId !== openId) throw new Error('NOT_ROOM_OWNER')

      const targetRes = await transaction.collection('room_players').where({
        roomId,
        openId: targetOpenId
      }).limit(100).get()
      if (targetRes.data.length === 0) throw new Error('PLAYER_NOT_FOUND')

      if (room.ownerOpenId === targetOpenId) throw new Error('CANNOT_KICK_OWNER')

      const activeTargets = targetRes.data.filter((target) => target.status === 'active')
      if (activeTargets.length === 0) {
        return { success: true, status: targetRes.data[0].status }
      }

      for (const target of activeTargets) {
        await transaction.collection('room_players').doc(target._id).update({
          data: {
            status: 'kicked',
            kickedAt: timestamp,
            kickedBy: openId,
            updatedAt: timestamp
          }
        })
      }
      await transaction.collection('rooms').doc(roomId).update({
        data: {
          playerCount: _.inc(-activeTargets.length),
          updatedAt: timestamp
        }
      })
      await addRoomEvent(transaction, {
        roomId,
        type: 'player_kicked',
        actorOpenId: openId,
        payload: { targetOpenId },
        createdAt: timestamp
      })

      return { success: true, status: 'kicked', changedCount: activeTargets.length }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
