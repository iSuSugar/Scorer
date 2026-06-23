const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

function success(data) {
  return { ok: true, data }
}

function failure(errorCode, message) {
  return { ok: false, errorCode, message }
}

async function addRoomEvent(data) {
  try {
    await db.collection('room_events').add({ data })
  } catch (error) {
    console.warn('room_events write skipped:', error.message || error)
  }
}

exports.main = async (event) => {
  const openId = cloud.getWXContext().OPENID
  const roomId = String(event.roomId || '')
  const name = String(event.name || '').trim().slice(0, 24)
  const timestamp = Date.now()

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId || !name) return failure('INVALID_PARAMS', 'roomId and name required')

  try {
    const roomRes = await db.collection('rooms').doc(roomId).get()
    const room = roomRes.data
    if (!room) return failure('ROOM_NOT_FOUND', 'room not found')
    if (room.ownerOpenId !== openId) return failure('NOT_ROOM_OWNER', 'only owner can rename room')

    await db.collection('rooms').doc(roomId).update({
      data: {
        name,
        updatedAt: timestamp
      }
    })

    await addRoomEvent({
      roomId,
      type: 'room_name_updated',
      actorOpenId: openId,
      payload: { name },
      createdAt: timestamp
    })

    return success({ success: true, name })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'updateRoomName failed')
  }
}
