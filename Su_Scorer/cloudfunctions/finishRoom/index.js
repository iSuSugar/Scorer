const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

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
      if (room.ownerOpenId !== openId) throw new Error('NOT_ROOM_OWNER')
      if (room.status !== 'playing') throw new Error('ROOM_NOT_PLAYING')

      await transaction.collection('rooms').doc(roomId).update({
        data: {
          status: 'finished',
          finishedAt: timestamp,
          updatedAt: timestamp
        }
      })
      await addRoomEvent(transaction, {
        roomId,
        type: 'room_finished',
        actorOpenId: openId,
        payload: {},
        createdAt: timestamp
      })

      return { success: true }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
