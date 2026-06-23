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

function normalizeNickname(value) {
  const text = String(value || '').trim()
  return text.length > 0 ? text.slice(0, 16) : '玩家'
}

async function findRoom(transaction, roomId, roomCode) {
  if (roomId) {
    const roomRes = await transaction.collection('rooms').doc(roomId).get()
    return roomRes.data
  }

  const roomRes = await transaction.collection('rooms').where({ roomCode }).limit(1).get()
  return roomRes.data[0]
}

async function addRoomEvent(transaction, data) {
  try {
    await transaction.collection('room_events').add({ data })
  } catch (error) {
    console.warn('room_events write skipped:', error.message || error)
  }
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext()
  const openId = wxContext.OPENID
  const roomId = String(event.roomId || '')
  const roomCode = String(event.roomCode || '')
  const nickname = normalizeNickname(event.nickname)
  const avatarUrl = String(event.avatarUrl || '')
  const timestamp = Date.now()

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId && !roomCode) return failure('INVALID_PARAMS', 'roomId or roomCode required')

  try {
    const result = await db.runTransaction(async (transaction) => {
      const room = await findRoom(transaction, roomId, roomCode)
      if (!room) throw new Error('ROOM_NOT_FOUND')
      if (room.status !== 'playing') throw new Error('ROOM_NOT_PLAYING')

      const playerRes = await transaction.collection('room_players').where({
        roomId: room._id,
        openId
      }).limit(100).get()

      if (playerRes.data.length > 0) {
        const kickedPlayer = playerRes.data.find((item) => item.status === 'kicked')
        if (kickedPlayer) {
          throw new Error('PLAYER_KICKED')
        }

        const activePlayer = playerRes.data.find((item) => item.status === 'active')
        if (activePlayer) {
          return {
            roomId: room._id,
            playerId: activePlayer._id
          }
        }

        const player = playerRes.data[0]
        await transaction.collection('room_players').doc(player._id).update({
          data: {
            status: 'active',
            leftAt: null,
            nickname,
            avatarUrl,
            updatedAt: timestamp
          }
        })

        for (let i = 1; i < playerRes.data.length; i++) {
          await transaction.collection('room_players').doc(playerRes.data[i]._id).update({
            data: {
              status: 'left',
              updatedAt: timestamp
            }
          })
        }

        await transaction.collection('rooms').doc(room._id).update({
          data: {
            playerCount: _.inc(1),
            updatedAt: timestamp
          }
        })

        return {
          roomId: room._id,
          playerId: player._id
        }
      }

      if (Number(room.playerCount || 0) >= Number(room.maxPlayers || 8)) {
        throw new Error('ROOM_FULL')
      }

      const addRes = await transaction.collection('room_players').add({
        data: {
          roomId: room._id,
          openId,
          nickname,
          avatarUrl,
          score: 0,
          role: 'player',
          status: 'active',
          joinedAt: timestamp,
          updatedAt: timestamp
        }
      })

      await transaction.collection('rooms').doc(room._id).update({
        data: {
          playerCount: _.inc(1),
          updatedAt: timestamp
        }
      })

      await addRoomEvent(transaction, {
        roomId: room._id,
        type: 'player_joined',
        actorOpenId: openId,
        payload: {},
        createdAt: timestamp
      })

      return {
        roomId: room._id,
        playerId: addRes._id
      }
    })

    return success(result)
  } catch (error) {
    const code = error.message || 'INTERNAL_ERROR'
    return failure(code, code)
  }
}
