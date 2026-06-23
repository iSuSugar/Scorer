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

async function transferOwnerIfNeeded(transaction, room, roomId, leavingOpenId, timestamp) {
  if (room.ownerOpenId !== leavingOpenId) return null

  const nextOwnerRes = await transaction.collection('room_players').where({
    roomId,
    openId: _.neq(leavingOpenId),
    status: 'active'
  }).orderBy('joinedAt', 'asc').limit(1).get()

  if (nextOwnerRes.data.length === 0) return null

  const nextOwner = nextOwnerRes.data[0]
  await transaction.collection('room_players').doc(nextOwner._id).update({
    data: {
      role: 'owner',
      updatedAt: timestamp
    }
  })

  return nextOwner.openId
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

      const playerRes = await transaction.collection('room_players').where({
        roomId,
        openId,
        status: 'active'
      }).limit(100).get()
      if (playerRes.data.length === 0) throw new Error('PLAYER_NOT_FOUND')

      for (const player of playerRes.data) {
        await transaction.collection('room_players').doc(player._id).update({
          data: {
            role: player.role === 'owner' ? 'player' : player.role,
            status: 'left',
            leftAt: timestamp,
            updatedAt: timestamp
          }
        })
      }
      const nextOwnerOpenId = await transferOwnerIfNeeded(transaction, room, roomId, openId, timestamp)
      const roomUpdateData = {
        playerCount: _.inc(-playerRes.data.length),
        updatedAt: timestamp
      }
      if (nextOwnerOpenId != null) {
        roomUpdateData.ownerOpenId = nextOwnerOpenId
      }

      await transaction.collection('rooms').doc(roomId).update({ data: roomUpdateData })
      await addRoomEvent(transaction, {
        roomId,
        type: 'player_left',
        actorOpenId: openId,
        payload: { nextOwnerOpenId },
        createdAt: timestamp
      })

      return { success: true, status: 'left', changedCount: playerRes.data.length, nextOwnerOpenId }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
