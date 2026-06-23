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
  const nickname = String(event.nickname || '').trim().slice(0, 16)
  const hasAvatarUrl = Object.prototype.hasOwnProperty.call(event, 'avatarUrl')
  const avatarUrl = String(event.avatarUrl || '')
  const timestamp = Date.now()

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId || !nickname) return failure('INVALID_PARAMS', 'roomId and nickname required')

  try {
    const playerRes = await db.collection('room_players').where({ roomId, openId }).limit(1).get()
    if (playerRes.data.length === 0) return failure('PLAYER_NOT_FOUND', 'player not found')

    const updateData = {
      nickname,
      updatedAt: timestamp
    }
    if (hasAvatarUrl) updateData.avatarUrl = avatarUrl

    await db.collection('room_players').doc(playerRes.data[0]._id).update({ data: updateData })

    await addRoomEvent({
      roomId,
      type: 'nickname_updated',
      actorOpenId: openId,
      payload: hasAvatarUrl ? { nickname, avatarUrl } : { nickname },
      createdAt: timestamp
    })

    return success({ success: true })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'updateNickname failed')
  }
}
