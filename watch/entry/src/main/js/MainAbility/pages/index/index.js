// 腕上车控 · 华为 Light Wearable 表端（Wear Engine 蓝牙 P2P 版）
// 手机端：口袋车控 WE 版（com.example.wephone，按你自己的包名/证书修改下面两行），蓝牙直连，不依赖 Wi-Fi / 局域网。
var PHONE_PKG = 'com.example.wephone'
var PHONE_FP = 'YOUR_PHONE_CERT_SHA256_UPPERCASE'
var SHARD_PREFIX = 'W1|'
var CHUNK = 560
var HEARTBEAT_MS = 20000
var OFFLINE_MS = 65000

var VM = null
var we = null
var subscribed = false
var online = false
var seq = 0
var statusId = ''
var prepareId = ''
var executeId = ''
var brandId = ''
var brandName = ''
var vehicleId = ''
var vehicleName = ''
// 车图：轻量穿戴的 image 只认编译期打进 HAP 的本地图（实测运行时 data URI 不生效），
// 所以按手机端下发的 brand 选本地预置车图；car.png = 长安启源 Q05 2025 经典款（取自手机 WE 组件）。
var CAR_IMAGE_DEFAULT = '/common/images/car.png'
var CAR_IMAGE_MAP = { qiyuan: '/common/images/car.png' }
var rangeKm = null
var batteryPct = -1
var rangeText = ''
var lockDir = ''
var lockState = ''
var controls = null
var slotList = []
var slotLabels = {}
var slotStates = {}
var slotAvailable = []
var slotTapActions = []
var slotNotice = ''
var lastStatusAt = 0
var prep = null
var pending = null
var shards = {}
var weMsgSeq = 0
var rxCount = 0
var txCount = 0
var lastRx = 0
var lastTx = 0
var lastSubTry = 0
var lastHelloAt = 0
var lastTick = 0
// p48: 能力探测与通道选择
var verStr = ''
var version = 0
var versionReady = false
var capMask = 0
var useWeSub = false
var useWeSend = false
var subBusy = false
var lastErr = ''

function nowMs() {
  try { return Date.now() } catch (e) { return 0 }
}

function newId(p) {
  seq++
  var n = 0
  try { n = Date.now() % 100000000 } catch (e) { n = 0 }
  var s = ''
  try { s = n.toString(36) } catch (e1) { s = '' + seq }
  return p + 'w' + s + 'x' + seq
}

function clip(s, max) {
  var t = ''
  try { t = '' + s } catch (e) { t = '' }
  if (t.length > max) { t = t.substring(0, max) + '..' }
  return t
}

function setSt(s) {
  if (!VM) return
  try { VM.st = clip(s, 90) } catch (e) {}
}

var SHOW_DBG = false

function setDbg(s) {
  if (!VM) return
  if (!SHOW_DBG) { try { VM.dbg = '' } catch (e0) {} return }
  try { VM.dbg = clip(s, 44) } catch (e) {}
}

function refreshDbg() {
  var s = 'v' + (version || verStr || '?') + ' c' + capMask.toString(16) + ' ' + (useWeSub ? 'w' : 'f') +
    ' s' + (subscribed ? 1 : 0) + 'o' + (online ? 1 : 0) + ' r' + rxCount + ' t' + txCount
  if (lastErr) { s = s + ' ' + lastErr }
  setDbg(s)
}

function dumpArgs(args) {
  var n = 0
  try { n = args.length } catch (e0) { n = 0 }
  var s = 'n' + n
  for (var i = 0; i < n && i < 3; i++) {
    var t = ''
    try {
      var v = args[i]
      if (v === undefined) { t = 'undef' } else if (v === null) { t = 'null' } else if (typeof v === 'object') {
        t = 'obj'
        try { t = 'obj{' + v.code + ',' + v.msg + ',' + v.message + ',' + v.data + '}' } catch (e1) {}
      } else { t = typeof v + ':' + ('' + v) }
    } catch (e2) { t = '?' }
    if (t.length > 18) { t = t.substring(0, 18) }
    s = s + ' ' + t
  }
  return s
}

function refreshInfo() {
  if (!VM) return
  var brand = brandName ? brandName : '我的座驾'
  if (vehicleName && brand.indexOf(vehicleName) < 0) { brand = brand + ' ' + vehicleName }
  var lockTxt = ''
  if (lockState === 'locked') { lockTxt = '已锁车' }
  else if (lockState === 'unlocked') { lockTxt = '已解锁' }
  var conn = online ? ('蓝牙已连接' + (lockTxt ? ' · ' + lockTxt : '')) : '未连接手机'
  try { VM.brandLine = clip(brand, 18) } catch (e0) {}
  try {
    VM.connLine = conn
    VM.dotColor = online ? '#21c17a' : '#b3bcc9'
    if (!online) {
      VM.rangeNum = '--'
      VM.batteryLine = ''
      VM.barW = '0px'
    } else {
      VM.rangeNum = (rangeKm !== null && rangeKm !== undefined && ('' + rangeKm) !== '') ? ('' + rangeKm) : '--'
      if (batteryPct >= 0 && batteryPct <= 100) {
        VM.batteryLine = '电量 ' + batteryPct + '%'
        var wpx = Math.round(348 * batteryPct / 100)
        if (wpx < 14) { wpx = 14 }
        if (wpx > 348) { wpx = 348 }
        VM.barW = wpx + 'px'
      } else {
        VM.batteryLine = ''
        VM.barW = '220px'
      }
    }
  } catch (e1) {}
  try { refreshTiles() } catch (e2) {}
  refreshCarImage()
}

function refreshCarImage() {
  if (!VM) return
  var key = ('' + brandId).toLowerCase()
  var src = CAR_IMAGE_MAP[key] || CAR_IMAGE_DEFAULT
  try { if (VM.carSrc !== src) { VM.carSrc = src } } catch (e) {}
}

// ------------------------- 卡槽按钮（跟随手机端表盘工坊的按钮卡槽） -------------------------
// 手机端 status 回复里的 mapped / available / controlLabels / controlStates / controlDirections
// 决定了手表上显示哪几个按钮、顺序、文案、方向和是否可用。

var KNOWN_ACTIONS = ['lock', 'climate', 'window_vent', 'trunk', 'find', 'window_open',
  'window_toggle', 'heat', 'cool', 'purify', 'defrost', 'engine', 'charge_port', 'sunroof',
  'li_remote', 'li_frunk', 'li_left', 'li_right', 'li_wheel', 'sentry', 'unlock',
  'climate_toggle', 'lynk_unlock', 'lynk_window', 'lynk_kjck', 'lynk_ccqk']

var SWITCH_NAMES = {
  climate: '空调',
  heat: '升温',
  cool: '降温',
  purify: '净化',
  defrost: '除霜',
  engine: '发动机',
  charge_port: '充电口',
  sunroof: '天窗',
  sentry: '哨兵',
  li_remote: '授权驾驶',
  li_frunk: '前备厢',
  li_left: '左侧滑门',
  li_right: '右侧滑门',
  li_wheel: '方向盘加热'
}

var DEFAULT_LABELS = {
  lock: '车锁',
  unlock: '解锁',
  climate: '空调',
  climate_toggle: '空调',
  trunk: '后备箱',
  find: '寻车',
  window_open: '窗全开',
  window_vent: '窗微开',
  window_toggle: '切换车窗',
  heat: '快升温',
  cool: '快降温',
  purify: '净化',
  defrost: '除霜',
  engine: '发动机',
  charge_port: '充电口',
  sunroof: '天窗',
  li_remote: '授权驾驶',
  li_frunk: '前备厢',
  li_left: '左侧滑门',
  li_right: '右侧滑门',
  li_wheel: '方向盘加热',
  sentry: '哨兵'
}

var ACTION_ICONS = {
  lock: 'lock',
  unlock: 'unlock',
  climate: 'climate',
  climate_toggle: 'climate',
  trunk: 'trunk',
  find: 'find',
  window_open: 'window_open',
  window_vent: 'window_vent',
  window_toggle: 'window_open',
  heat: 'heat',
  cool: 'cool',
  purify: 'purify',
  defrost: 'defrost',
  engine: 'engine',
  charge_port: 'charge_port',
  sunroof: 'sunroof',
  li_remote: 'engine',
  li_frunk: 'trunk',
  li_left: 'window_open',
  li_right: 'window_open',
  li_wheel: 'heat',
  sentry: 'sentry'
}

function inList(list, v) {
  if (!list) { return false }
  for (var i = 0; i < list.length; i++) {
    if (list[i] === v) { return true }
  }
  return false
}

function trimText(s) {
  var t = '' + s
  var a = 0
  var b = t.length
  while (a < b && (t.charAt(a) === ' ' || t.charAt(a) === '\t' || t.charAt(a) === '\n')) { a++ }
  while (b > a && (t.charAt(b - 1) === ' ' || t.charAt(b - 1) === '\t' || t.charAt(b - 1) === '\n')) { b-- }
  return t.substring(a, b)
}

function slotDirection(id) {
  if (!controls) { return '' }
  var d = ''
  try { if (controls[id]) { d = '' + controls[id] } } catch (e0) { d = '' }
  if (d !== 'open' && d !== 'close' && d !== 'lock' && d !== 'unlock') { return '' }
  return d
}

function needsDir(id) {
  if (id === 'lock' || id === 'window_open' || id === 'window_vent' || id === 'trunk') { return true }
  return !!SWITCH_NAMES[id]
}

function labelFor(id, dir) {
  if (id === 'lock') {
    if (dir === 'lock') { return '上锁' }
    if (dir === 'unlock') { return '解锁' }
    return '车锁'
  }
  if (id === 'unlock') { return '解锁' }
  if (id === 'window_open') { return dir === 'close' ? '关窗' : '窗全开' }
  if (id === 'window_vent') { return dir === 'close' ? '关窗' : '窗微开' }
  if (id === 'window_toggle') { return '切换车窗' }
  if (id === 'trunk') {
    if (dir === 'open') { return '开后备箱' }
    if (dir === 'close') { return '关后备箱' }
    return '后备箱'
  }
  if (SWITCH_NAMES[id]) {
    if (dir === 'open') { return '开' + SWITCH_NAMES[id] }
    if (dir === 'close') { return '关' + SWITCH_NAMES[id] }
    return DEFAULT_LABELS[id] || SWITCH_NAMES[id]
  }
  return DEFAULT_LABELS[id] || '车控'
}

function iconFor(id, dir) {
  if (id === 'lock') {
    return dir === 'unlock' ? '/common/images/unlock.png' : '/common/images/lock.png'
  }
  var base = ACTION_ICONS[id] || 'generic'
  return '/common/images/' + base + '.png'
}

function slotInfo(i) {
  var id = (i >= 0 && i < slotList.length) ? ('' + slotList[i]) : ''
  if (!id) { return null }
  var dir = slotDirection(id)
  var custom = ''
  try { if (slotLabels && slotLabels[id]) { custom = trimText('' + slotLabels[id]) } } catch (e0) { custom = '' }
  if (custom.length > 5) { custom = custom.substring(0, 5) }
  var unverified = id.indexOf('lynk_') === 0 && !custom
  var state = ''
  try { if (slotStates && slotStates[id]) { state = '' + slotStates[id] } } catch (e1) { state = '' }
  var loading = state === 'loading'
  var label = unverified ? '待验证' : (custom ? custom : labelFor(id, dir))
  if (loading) { label = '加载中' }
  var avail = inList(slotAvailable, id)
  var blocked = unverified || loading || state === 'unknown' || state === 'state_unknown' || !avail
  return {
    id: id,
    dir: dir,
    label: label,
    icon: iconFor(id, dir),
    blocked: blocked,
    state: state,
    loading: loading,
    unverified: unverified
  }
}

function textWidthFor(label) {
  var len = label ? label.length : 0
  var w = len * 19 + 6
  if (w < 40) { w = 40 }
  if (w > 124) { w = 124 }
  return w + 'px'
}

function applyTile(i, x, y, w, h, op, label, icon, tw) {
  if (!VM) { return }
  var xs = x + 'px'
  var ys = y + 'px'
  var ws = w + 'px'
  var hs = h + 'px'
  try {
    if (i === 0) {
      VM.t1X = xs; VM.t1Y = ys; VM.t1W = ws; VM.t1H = hs; VM.t1Op = op; VM.t1Label = label; VM.t1Icon = icon; VM.t1TW = tw
    } else if (i === 1) {
      VM.t2X = xs; VM.t2Y = ys; VM.t2W = ws; VM.t2H = hs; VM.t2Op = op; VM.t2Label = label; VM.t2Icon = icon; VM.t2TW = tw
    } else if (i === 2) {
      VM.t3X = xs; VM.t3Y = ys; VM.t3W = ws; VM.t3H = hs; VM.t3Op = op; VM.t3Label = label; VM.t3Icon = icon; VM.t3TW = tw
    } else if (i === 3) {
      VM.t4X = xs; VM.t4Y = ys; VM.t4W = ws; VM.t4H = hs; VM.t4Op = op; VM.t4Label = label; VM.t4Icon = icon; VM.t4TW = tw
    } else if (i === 4) {
      VM.t5X = xs; VM.t5Y = ys; VM.t5W = ws; VM.t5H = hs; VM.t5Op = op; VM.t5Label = label; VM.t5Icon = icon; VM.t5TW = tw
    }
  } catch (e0) {}
}

function refreshTiles() {
  if (!VM) { return }
  var n = slotList.length
  var five = n >= 5
  var POS4 = [[30, 194, 170, 60], [208, 194, 170, 60], [30, 262, 170, 60], [208, 262, 170, 60], [119, 310, 170, 56]]
  var POS5 = [[30, 190, 170, 56], [208, 190, 170, 56], [30, 250, 170, 56], [208, 250, 170, 56], [119, 310, 170, 56]]
  var P = five ? POS5 : POS4
  for (var i = 0; i < 5; i++) {
    var info = slotInfo(i)
    var x = 119
    var y = 310
    var w = 0
    var h = 0
    var op = '0'
    var label = ''
    var icon = '/common/images/generic.png'
    var tw = '40px'
    if (info) {
      var p = P[i]
      x = p[0]; y = p[1]; w = p[2]; h = p[3]
      if (!five && n === 3 && i === 2) { x = 119; y = 262 }
      if (!five && n === 1 && i === 0) { x = 119; y = 228 }
      label = info.label
      icon = info.icon
      tw = textWidthFor(label)
      op = (!online || info.blocked) ? '0.36' : '1'
    }
    applyTile(i, x, y, w, h, op, label, icon, tw)
  }
  try {
    VM.pillTop = five ? '376px' : '338px'
    VM.footTop = five ? '426px' : '396px'
  } catch (e1) {}
}

function readSlots(msg) {
  var next = []
  var arr = msg.mapped
  if (arr && arr.length) {
    for (var i = 0; i < arr.length; i++) {
      if (next.length >= 5) { break }
      var id = '' + arr[i]
      if (!id) { continue }
      if (!inList(KNOWN_ACTIONS, id)) { continue }
      if (inList(next, id)) { continue }
      next.push(id)
    }
  }
  slotList = next
  slotLabels = {}
  slotStates = {}
  slotAvailable = []
  slotTapActions = []
  slotNotice = ''
  try { if (msg.controlLabels && typeof msg.controlLabels === 'object') { slotLabels = msg.controlLabels } } catch (e0) {}
  try { if (msg.controlStates && typeof msg.controlStates === 'object') { slotStates = msg.controlStates } } catch (e1) {}
  var availGiven = false
  try {
    if (msg.available && msg.available.length !== undefined) {
      availGiven = true
      for (var k = 0; k < msg.available.length; k++) { slotAvailable.push('' + msg.available[k]) }
    }
  } catch (e2) {}
  if (!availGiven) {
    for (var a = 0; a < next.length; a++) { slotAvailable.push(next[a]) }
  }
  try {
    if (msg.tapActions && msg.tapActions.length) {
      for (var t = 0; t < msg.tapActions.length; t++) { slotTapActions.push('' + msg.tapActions[t]) }
    }
  } catch (e3) {}
  try { if (msg.controlNotice) { slotNotice = '' + msg.controlNotice } } catch (e4) {}
}

function tapSlot(i) {
  var info = slotInfo(i)
  if (!info) { return }
  if (!requireOnline()) { return }
  if (info.blocked) {
    if (info.unverified) {
      setSt('该按钮待验证，请在手机端标记')
    } else if (info.loading) {
      setSt('操作处理中，请稍候')
    } else if (info.state === 'unknown' || info.state === 'state_unknown') {
      setSt('按钮状态未知，请先刷新车况')
      askStatus()
    } else if (slotNotice) {
      setSt(clip(slotNotice, 60))
    } else {
      setSt('按钮暂不可用，请刷新车况')
      askStatus()
    }
    return
  }
  var now = nowMs()
  if (pending && pending.action === info.id && pending.dir === info.dir && (now - pending.ts) < 12000) {
    var p = pending
    pending = null
    sendExecute(p)
    return
  }
  if (needsDir(info.id) && !info.dir) {
    pending = null
    setSt('车况未就绪，正在刷新…')
    askStatus()
    return
  }
  sendPrepare(info.id, info.label, info.dir)
}

// 把非 ASCII 字符转成 JSON unicode 转义，保证分片是纯 ASCII（1 字符 = 1 字节）
function toAscii(text) {
  var out = ''
  var n = text.length
  for (var i = 0; i < n; i++) {
    var c = text.charCodeAt(i)
    if (c >= 32 && c <= 126) {
      out += text.charAt(i)
    } else {
      var h = c.toString(16)
      while (h.length < 4) { h = '0' + h }
      out += '\\u' + h
    }
  }
  return out
}

// ------------------------- 蓝牙 P2P 收发 -------------------------

function probeCaps() {
  var mask = 0
  try { if (we && typeof we.subscribeMsg === 'function') { mask = mask | 1 } } catch (e1) {}
  try { if (we && typeof we.sendMsg === 'function') { mask = mask | 2 } } catch (e2) {}
  try {
    if (typeof FeatureAbility !== 'undefined' && FeatureAbility && typeof FeatureAbility.subscribeMsg === 'function') {
      mask = mask | 4
    }
  } catch (e3) {}
  try {
    if (typeof FeatureAbility !== 'undefined' && FeatureAbility && typeof FeatureAbility.sendMsg === 'function') {
      mask = mask | 8
    }
  } catch (e4) {}
  capMask = mask
}

// 官方 SDK 逻辑：服务版本 >= 401 用 wearengine.subscribeMsg/sendMsg，否则用 FeatureAbility 全局对象
function applyApiChoice() {
  var weSub = (capMask & 1) === 1
  var weSend = (capMask & 2) === 2
  var faSub = (capMask & 4) === 4
  var faSend = (capMask & 8) === 8
  var useFa = false
  if (version > 0) { useFa = version < 401 } else { useFa = faSub }
  useWeSub = (useFa && faSub) ? false : weSub
  useWeSend = (useFa && faSend) ? false : weSend
  refreshDbg()
}

function fetchVersion(done) {
  var finished = false
  var finish = function () {
    if (finished) { return }
    finished = true
    if (!versionReady) {
      versionReady = true
      applyApiChoice()
    }
    if (done) { done() }
  }
  try {
    we.getWearEngineVersion({
      sdkVersion: '3',
      complete: function (data) {
        try {
          if (data) {
            verStr = '' + data
            var arr = verStr.split('.')
            var lastNum = arr[arr.length - 1]
            var v = parseInt(lastNum, 10)
            if (!isNaN(v)) { version = v }
          }
        } catch (e1) {}
        finish()
      },
      fail: function () { finish() }
    })
  } catch (e2) {
    finish()
  }
  try {
    setTimeout(finish, 1500)
  } catch (e3) {}
}

function initWe() {
  try {
    we = requireNative('system.wearengine')
  } catch (e0) {
    we = null
  }
  if (!we) {
    try { VM.connLine = '蓝牙不可用' } catch (e1) {}
    setSt('此手表不支持 Wear Engine 蓝牙直连')
    return false
  }
  probeCaps()
  applyApiChoice()
  setPeerInfo()
  return true
}

// 每次（重新）订阅前都重新设置一次对端手机应用信息，避免服务版本未就绪时设置被丢弃
function setPeerInfo() {
  try {
    we.setPackageName({
      appName: PHONE_PKG,
      complete: function () {},
      fail: function () { lastErr = 'pkf' + dumpArgs(arguments); refreshDbg() }
    })
  } catch (e2) { lastErr = 'pkx'; refreshDbg() }
  try {
    we.setFingerprint({
      appName: PHONE_PKG,
      appCert: PHONE_FP,
      complete: function () {},
      fail: function () { lastErr = 'fpf' + dumpArgs(arguments); refreshDbg() }
    })
  } catch (e3) { lastErr = 'fpx'; refreshDbg() }
}

function markSubscribed() {
  if (subscribed) { return }
  subscribed = true
  lastErr = ''
  refreshDbg()
  sendHello()
}

function onSubSuccess(data) {
  subBusy = false
  try {
    if (!data) { markSubscribed(); return }
    if (data.isRegister) { markSubscribed(); return }
    if (data.isFileType) { return }
    if (data.message !== undefined) {
      onWeText('' + data.message)
      return
    }
    // 空对象/未知结构：按注册成功处理（官方 SDK 对无 data 也是 onSuccess）
    markSubscribed()
  } catch (e1) {}
}

function onSubFail() {
  subBusy = false
  subscribed = false
  lastErr = 'subf' + dumpArgs(arguments)
  refreshDbg()
}

function subscribe() {
  if (!we || subscribed || subBusy) return
  if (!versionReady) { return }
  lastSubTry = nowMs()
  subBusy = true
  setPeerInfo()
  try {
    if (useWeSub) {
      try { if (typeof we.unsubscribeMsg === 'function') { we.unsubscribeMsg() } } catch (eu) {}
      we.subscribeMsg({ success: onSubSuccess, fail: onSubFail })
    } else if (typeof FeatureAbility !== 'undefined' && FeatureAbility && typeof FeatureAbility.subscribeMsg === 'function') {
      try { FeatureAbility.unsubscribeMsg() } catch (eu2) {}
      FeatureAbility.subscribeMsg({ success: onSubSuccess, fail: onSubFail })
    } else {
      subBusy = false
      lastErr = 'nosub'
      refreshDbg()
    }
  } catch (e2) {
    subBusy = false
    subscribed = false
    lastErr = 'subx'
    refreshDbg()
  }
}

function onWeText(text) {
  lastRx = nowMs()
  rxCount++
  lastErr = ''
  if (!online) {
    online = true
    refreshInfo()
  }
  refreshDbg()
  if (text.indexOf(SHARD_PREFIX) === 0) {
    handleShard(text)
  } else {
    parseAndHandle(text)
  }
}

function handleShard(text) {
  var p1 = text.indexOf('|')
  var p2 = text.indexOf('|', p1 + 1)
  var p3 = text.indexOf('|', p2 + 1)
  var p4 = text.indexOf('|', p3 + 1)
  if (p1 < 0 || p2 < 0 || p3 < 0 || p4 < 0) { return }
  var id = text.substring(p1 + 1, p2)
  var idx = 0
  var total = 0
  try {
    idx = parseInt(text.substring(p2 + 1, p3), 10)
    total = parseInt(text.substring(p3 + 1, p4), 10)
  } catch (e) { return }
  if (!(total > 0 && total <= 24) || !(idx >= 0 && idx < total)) { return }
  var chunk = text.substring(p4 + 1)
  var s = shards[id]
  if (!s) {
    s = { parts: [], got: 0, ts: nowMs() }
    shards[id] = s
  }
  if (s.parts[idx] === undefined) {
    s.parts[idx] = chunk
    s.got++
  }
  if (s.got < total) { return }
  var full = ''
  for (var i = 0; i < total; i++) {
    if (s.parts[i] !== undefined) { full += s.parts[i] }
  }
  delete shards[id]
  parseAndHandle(full)
}

function parseAndHandle(text) {
  var msg = null
  try { msg = JSON.parse(text) } catch (e) { msg = null }
  if (!msg) { return }
  try { handleFrame(msg) } catch (e1) {}
}

function onTxOk() {
  lastTx = nowMs()
  txCount++
  lastErr = ''
  refreshDbg()
}

function onTxFail() {
  lastErr = 'txf' + dumpArgs(arguments)
  refreshDbg()
}

function sendFrame(frame) {
  var opt = {
    deviceId: 'remote',
    bundleName: PHONE_PKG,
    abilityName: '',
    message: frame,
    success: onTxOk,
    fail: onTxFail
  }
  try {
    if (useWeSend && we && typeof we.sendMsg === 'function') {
      we.sendMsg(opt)
    } else if (typeof FeatureAbility !== 'undefined' && FeatureAbility && typeof FeatureAbility.sendMsg === 'function') {
      FeatureAbility.sendMsg(opt)
    } else {
      lastErr = 'nosend'
      refreshDbg()
    }
  } catch (e1) {
    lastErr = 'sendx'
    refreshDbg()
  }
}

function sendRaw(text) {
  if (!we || !text || !versionReady) { return }
  var ascii = toAscii(text)
  var n = ascii.length
  var total = 1
  try { total = Math.ceil(n / CHUNK) } catch (e0) { total = 1 }
  if (total < 1) { total = 1 }
  if (total > 24) { total = 24 }
  weMsgSeq++
  var id = 'w' + weMsgSeq
  for (var i = 0; i < total; i++) {
    var from = i * CHUNK
    var to = from + CHUNK
    if (to > n) { to = n }
    var part = from <= n ? ascii.substring(from, to) : ''
    var frame = SHARD_PREFIX + id + '|' + i + '|' + total + '|' + part
    sendFrame(frame)
  }
}

function sendText(obj) {
  var text = ''
  try { text = JSON.stringify(obj) } catch (e) { text = '' }
  if (!text) { return }
  sendRaw(text)
}

function sendHello() {
  lastHelloAt = nowMs()
  sendText({ v: 1, type: 'hello', id: newId('h'), bandApp: '1.1.0', lite: true })
}

function askStatus() {
  lastStatusAt = nowMs()
  statusId = newId('s')
  sendText({ v: 1, type: 'status', id: statusId })
}

function dirFor(action) {
  if (action === 'lock') {
    if (lockDir === 'lock' || lockDir === 'unlock') { return lockDir }
    return ''
  }
  if (controls) {
    var v = ''
    try { v = '' + controls[action] } catch (e) { v = '' }
    if (v && v !== 'undefined' && v !== 'null') { return v }
  }
  return ''
}

function sendPrepare(action, label, dirOverride) {
  pending = null
  var dir = (dirOverride !== undefined && dirOverride !== null) ? dirOverride : dirFor(action)
  prep = { action: action, dir: dir, label: label }
  prepareId = newId('p')
  var body = { v: 1, type: 'prepare', id: prepareId, action: action }
  if (brandId) { body.brand = brandId }
  if (dir) { body.controlDirection = dir }
  if (vehicleId) { body.vehicleId = vehicleId }
  setSt('准备' + label + '…')
  sendText(body)
}

function sendExecute(p) {
  executeId = newId('e')
  var body = { v: 1, type: 'execute', id: executeId, action: p.action, token: p.token, compactAck: true, supportsWaitingUnlock: true }
  if (vehicleId) { body.vehicleId = vehicleId }
  setSt('发送' + p.label + '…')
  sendText(body)
}

// ------------------------- 业务状态机（沿用 p46） -------------------------

function applyStatus(msg) {
  statusId = ''
  var v = msg.vehicle || {}
  var stt = '' + (msg.status || '')
  if (msg.brand) { brandId = '' + msg.brand }
  if (msg.brandName) { brandName = '' + msg.brandName }
  if (msg.vehicleId) { vehicleId = '' + msg.vehicleId }
  if (msg.vehicleName) { vehicleName = '' + msg.vehicleName }
  if (v && v.totalKm !== undefined && v.totalKm !== null && ('' + v.totalKm) !== '') {
    var tk = parseInt(v.totalKm, 10)
    if (!isNaN(tk)) { rangeKm = tk }
  }
  var pct = -1
  if (v) {
    if (v.electricPercent !== undefined && v.electricPercent !== null && ('' + v.electricPercent) !== '') { pct = parseInt(v.electricPercent, 10) }
    if ((pct < 0 || isNaN(pct)) && v.fuelPercent !== undefined && v.fuelPercent !== null && ('' + v.fuelPercent) !== '') { pct = parseInt(v.fuelPercent, 10) }
  }
  batteryPct = (!isNaN(pct) && pct >= 0 && pct <= 100) ? pct : -1
  lockState = '' + (msg.lockState || '')
  controls = msg.controlDirections || null
  readSlots(msg)
  lockDir = ''
  if (controls) {
    try { if (controls.lock) { lockDir = '' + controls.lock } } catch (e) { lockDir = '' }
  }
  if (lockDir !== 'lock' && lockDir !== 'unlock') {
    if (lockState === 'locked') { lockDir = 'unlock' }
    else if (lockState === 'unlocked') { lockDir = 'lock' }
  }
  if (VM) {
    if (lockDir === 'lock') { VM.lockLabel = '锁车' }
    else if (lockDir === 'unlock') { VM.lockLabel = '解锁' }
  }
  if (v && v.totalKm) { rangeText = '续航' + v.totalKm + 'km' }
  refreshInfo()
  if (stt === 'ready' || stt === 'cached') {
    var note = '' + (msg.controlNotice || '')
    if (note) { setSt(note) }
    else if (stt === 'cached') { setSt('手机缓存车况') }
    else { setSt('车况已刷新') }
  } else {
    setSt(msg.message || msg.error || stt || '读取失败')
  }
}

function applyPrepare(msg) {
  prepareId = ''
  var s = '' + (msg.status || '')
  var err = '' + (msg.error || '')
  if (s === 'confirm' && msg.token && ('' + msg.token).length === 36 && prep) {
    var p = { token: '' + msg.token, action: prep.action, dir: prep.dir, label: prep.label }
    if (msg.confirmationRequired === true) {
      p.ts = nowMs()
      pending = p
      setSt('再点一次确认「' + p.label + '」')
    } else {
      pending = null
      sendExecute(p)
    }
    return
  }
  pending = null
  setSt(msg.message || err || s || '操作不可用')
}

function applyExecute(msg) {
  executeId = ''
  pending = null
  setSt(msg.message || msg.error || ('' + (msg.status || '')) || '已发送')
  // 车控执行需要时间：3 秒后自动刷新一次车况
  try {
    setTimeout(function () {
      if (online) { askStatus() }
    }, 3000)
  } catch (e1) {}
}

function handleReply(msg) {
  var id = '' + (msg.id || '')
  if (id !== '' && id === statusId) { applyStatus(msg); return }
  if (id !== '' && id === prepareId) { applyPrepare(msg); return }
  if (id !== '' && id === executeId) { applyExecute(msg); return }
  if (msg.error) { setSt('手机返回错误: ' + msg.error) }
}

function handleHello(msg) {
  if (msg.brandName) { brandName = '' + msg.brandName }
  if (msg.brand) { brandId = '' + msg.brand }
  if (msg.vehicleName) { vehicleName = '' + msg.vehicleName }
  refreshInfo()
  askStatus()
}

function handleFrame(msg) {
  var t = '' + (msg.type || '')
  if (t === 'hello-reply') { handleHello(msg) }
  else if (t === 'reply' || t === 'execute_ack') { handleReply(msg) }
}

function markOffline() {
  if (!online) { return }
  online = false
  pending = null
  brandName = ''
  rangeText = ''
  setSt('手机未连接，请打开「口袋车控」')
  refreshInfo()
  refreshDbg()
}

function tickClock() {
  if (!VM) return
  try {
    var d = new Date()
    var hh = d.getHours()
    var mm = d.getMinutes()
    VM.clock = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm
  } catch (e0) {}
}

function watchdog() {
  var now = nowMs()
  if (now - lastTick < 1000) { return }
  lastTick = now
  tickClock()
  for (var k in shards) {
    var s = shards[k]
    if (s && now - s.ts > 9000) { delete shards[k] }
  }
  if (!we) { return }
  if (!subscribed) {
    if (subBusy && now - lastSubTry > 6000) { subBusy = false; lastErr = 'subto'; refreshDbg() }
    if (!subBusy && versionReady && now - lastSubTry > 5000) { subscribe() }
    return
  }
  if (now - lastRx > HEARTBEAT_MS && now - lastHelloAt > HEARTBEAT_MS) {
    sendHello()
  }
  if (online && !pending && !statusId && now - lastStatusAt > 20000) {
    askStatus()
  }
  if (online && now - lastRx > OFFLINE_MS && now - lastHelloAt > 6000) {
    markOffline()
  }
}

function startWatchdog() {
  try {
    setInterval(watchdog, 300)
  } catch (e) {
    var loop = function () {
      try { watchdog() } catch (e1) {}
      try { setTimeout(loop, 300) } catch (e2) {}
    }
    try { setTimeout(loop, 300) } catch (e3) {}
  }
}

function requireOnline() {
  if (online) { return true }
  setSt('正在连接手机…')
  sendHello()
  return false
}

function doAction(action, label) {
  if (!requireOnline()) { return }
  var now = nowMs()
  if (pending && pending.action === action && (now - pending.ts) < 12000) {
    var p = pending
    pending = null
    sendExecute(p)
    return
  }
  if (action === 'lock' && lockDir !== 'lock' && lockDir !== 'unlock') {
    setSt('车况未就绪，正在刷新…')
    askStatus()
    return
  }
  sendPrepare(action, label)
}

function doLockImpl() {
  if (!requireOnline()) { return }
  var label = lockDir === 'lock' ? '锁车' : (lockDir === 'unlock' ? '解锁' : '锁车')
  doAction('lock', label)
}

function doFindImpl() {
  doAction('find', '寻车')
}

function doRefreshImpl() {
  if (!requireOnline()) { return }
  pending = null
  setSt('正在刷新车况…')
  askStatus()
}

function lockAction(dir, label) {
  if (!requireOnline()) { return }
  var now = nowMs()
  if (pending && pending.action === 'lock' && pending.dir === dir && (now - pending.ts) < 12000) {
    var p = pending
    pending = null
    sendExecute(p)
    return
  }
  sendPrepare('lock', label, dir)
}

function doUnlockImpl() {
  lockAction('unlock', '解锁')
}

function doLockCarImpl() {
  lockAction('lock', '锁车')
}

function doSyncImpl() {
  if (!requireOnline()) { return }
  pending = null
  setSt('正在同步…')
  sendHello()
}

export default {
  data: {
    carSrc: '/common/images/car.png',
    brandLine: '我的座驾',
    connLine: '正在连接…',
    dotColor: '#b3bcc9',
    rangeNum: '--',
    batteryLine: '',
    barW: '0px',
    clock: '--:--',
    t1Label: '', t1Icon: '/common/images/generic.png', t1X: '119px', t1Y: '310px', t1W: '0px', t1H: '0px', t1Op: '0', t1TW: '40px',
    t2Label: '', t2Icon: '/common/images/generic.png', t2X: '119px', t2Y: '310px', t2W: '0px', t2H: '0px', t2Op: '0', t2TW: '40px',
    t3Label: '', t3Icon: '/common/images/generic.png', t3X: '119px', t3Y: '310px', t3W: '0px', t3H: '0px', t3Op: '0', t3TW: '40px',
    t4Label: '', t4Icon: '/common/images/generic.png', t4X: '119px', t4Y: '310px', t4W: '0px', t4H: '0px', t4Op: '0', t4TW: '40px',
    t5Label: '', t5Icon: '/common/images/generic.png', t5X: '119px', t5Y: '310px', t5W: '0px', t5H: '0px', t5Op: '0', t5TW: '40px',
    pillTop: '338px',
    footTop: '396px',
    st: '正在打开…',
    dbg: ''
  },
  onInit: function () {
    VM = this
    startWatchdog()
    if (initWe()) {
      fetchVersion(function () { subscribe() })
    }
  },
  tap1: function () { tapSlot(0) },
  tap2: function () { tapSlot(1) },
  tap3: function () { tapSlot(2) },
  tap4: function () { tapSlot(3) },
  tap5: function () { tapSlot(4) },
  doUnlock: function () { doUnlockImpl() },
  doLockCar: function () { doLockCarImpl() },
  doLock: function () { doLockImpl() },
  doFind: function () { doFindImpl() },
  doRefresh: function () { doRefreshImpl() },
  doSync: function () { doSyncImpl() }
}
