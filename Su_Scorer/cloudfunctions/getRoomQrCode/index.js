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
  const requestedEnvVersion = String(event.envVersion || 'develop')
  const envVersion = ['develop', 'trial', 'release'].includes(requestedEnvVersion) ? requestedEnvVersion : 'develop'

  if (!openId) return failure('UNAUTHORIZED', 'missing openId')
  if (!roomId) return failure('INVALID_PARAMS', 'roomId required')

  try {
    const playerRes = await db.collection('room_players').where({
      roomId,
      openId
    }).limit(1).get()
    if (playerRes.data.length === 0) return failure('UNAUTHORIZED', 'not room member')

    const roomRes = await db.collection('rooms').doc(roomId).get()
    const room = roomRes.data
    if (!room) return failure('ROOM_NOT_FOUND', 'room not found')

    const roomCode = String(room.roomCode || '')
    if (!roomCode) return failure('ROOM_CODE_MISSING', 'room code missing')

    const qrRes = await cloud.openapi.wxacode.getUnlimited({
      scene: `roomCode=${roomCode}`,
      page: 'pages/index/index',
      checkPath: false,
      envVersion,
      width: 430
    })

    const uploadRes = await cloud.uploadFile({
      cloudPath: `room-qrcodes/${roomId}.jpg`,
      fileContent: qrRes.buffer
    })

    const tempRes = await cloud.getTempFileURL({
      fileList: [uploadRes.fileID]
    })

    return success({
      fileID: uploadRes.fileID,
      tempFileURL: tempRes.fileList[0] ? tempRes.fileList[0].tempFileURL : '',
      roomId,
      roomCode,
      envVersion
    })
  } catch (error) {
    return failure('INTERNAL_ERROR', error.message || 'getRoomQrCode failed')
  }
}
