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

function now() {
  return Date.now()
}

function normalizeNickname(value) {
  const text = String(value || '').trim()
  return text.length > 0 ? text.slice(0, 16) : '玩家'
}

function createRoomCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function createDefaultRoomName(timestamp) {
  const date = new Date(timestamp + 8 * 60 * 60 * 1000)
  const year = date.getUTCFullYear()
  const month = pad(date.getUTCMonth() + 1)
  const day = pad(date.getUTCDate())
  const hour = pad(date.getUTCHours())
  const minute = pad(date.getUTCMinutes())
  return `${year}-${month}-${day} ${hour}:${minute} 牌局`
}

async function addRoomEvent(data) {
  try {
    await db.collection('room_events').add({ data })
  } catch (error) {
    console.warn('room_events write skipped:', error.message || error)
  }
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext()
  const openId = wxContext.OPENID
  const maxPlayers = Number(event.maxPlayers || 8)
  const nickname = normalizeNickname(event.nickname)
  const avatarUrl = String(event.avatarUrl || '')
  const timestamp = now()
  const roomName = String(event.name || '').trim() || createDefaultRoomName(timestamp)

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (maxPlayers < 2 || maxPlayers > 20) return failure('INVALID_PARAMS', 'maxPlayers must be 2-20')

  try {
    let roomCode = createRoomCode()
    for (let i = 0; i < 5; i++) {
      const duplicated = await db.collection('rooms').where({ roomCode }).limit(1).get()
      if (duplicated.data.length === 0) break
      roomCode = createRoomCode()
    }

    const roomRes = await db.collection('rooms').add({
      data: {
        roomCode,
        name: roomName,
        createdDateText: roomName,
        ownerOpenId: openId,
        status: 'playing',
        maxPlayers,
        playerCount: 1,
        scoreSeq: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }
    })

    await db.collection('room_players').add({
      data: {
        roomId: roomRes._id,
        openId,
        nickname,
        avatarUrl,
        score: 0,
        role: 'owner',
        status: 'active',
        joinedAt: timestamp,
        updatedAt: timestamp
      }
    })

    await addRoomEvent({
      roomId: roomRes._id,
      type: 'room_created',
      actorOpenId: openId,
      payload: { roomCode, maxPlayers, name: roomName },
      createdAt: timestamp
    })

    return success({ roomId: roomRes._id, roomCode, name: roomName })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'createRoom failed')
  }
}
