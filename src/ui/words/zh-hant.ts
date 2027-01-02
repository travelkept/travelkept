// The app's words in Traditional Chinese, worded as in Taiwan (spec/platform.md, "The interface
// language").
//
// Glossary, so a thing has one name everywhere:
//   trip 行程          log 紀錄           place 地點         photo 照片
//   cover 封面         group 群組         to-do 待辦         sync 同步
//   share 分享         export 匯出        import 匯入        stop (of a group) 停留點
//   location history 位置歷程 (not 紀錄, which is a log)      estimated 推估
//   app 應用程式       home zone 主要時區  note 筆記          card 卡片
//   menu 選單          language 語言       device 裝置        setting 設定
// Counting words: 張 for photos (and cards), 筆 for logs, 個 for places and stops. No plural forms.
import type { Words } from "./en";

export const zhHant: Words = {
  counts: {
    photos: (n) => `${String(n)} 張照片`,
    logs: (n) => `${String(n)} 筆紀錄`,
  },
  unopened: {
    absent: "這台裝置上沒有這個行程",
    binned: "這個行程在「最近刪除」中",
  },
  account: {
    button: "帳戶",
    signInWith: (provider) => `使用 ${provider} 登入`,
  },
  menu: {
    button: "選單",
  },
  settings: {
    item: "設定…",
    title: "設定",
    subtitle: "這些設定只套用在這台裝置，適用所有行程。",
    close: "關閉",
  },
  language: {
    label: "語言",
    automatic: "自動（裝置語言）",
    keepFailed: "無法在這台裝置上保留語言設定，下次打開會跟隨裝置語言。",
  },
  list: {
    title: "行程",
    import: "匯入行程",
    new: "新增行程",
    menuFor: (name) => `「${name}」的選單`,
    noLogs: "還沒有紀錄",
    unreadable: "無法讀取這個行程",
    deleteUnreadable: "刪除",
    recentlyDeletedCount: (n) => `最近刪除 · ${String(n)}`,
    exportFailed: "無法匯出行程",
  },
  newTrip: {
    back: "返回行程列表",
    title: "新增行程",
    name: "名稱",
    nameMissing: "請為行程命名",
    homeZone: "主要時區",
    zoneNote: "照片本身沒有時區時，以此時區判斷拍攝時間。",
    create: "建立行程",
    import: "匯入行程",
    recentlyDeleted: "最近刪除",
  },
  install: {
    getApp: (system) => `下載 ${system} 應用程式`,
    appNote: "只有應用程式能保留照片的位置。在這裡建立的行程只會留在這個瀏覽器。",
    homeScreenSteps: "將這個應用程式加入主畫面，以保留你的行程。點「分享」，再點「加入主畫面」。在瀏覽器建立的行程只會留在瀏覽器。",
    dockSteps: (dock) => `將這個應用程式加入 ${dock}，以保留你的行程。選擇「檔案」，再選「加入 ${dock}」。在瀏覽器建立的行程只會留在瀏覽器。`,
    note: "安裝應用程式，將行程保留在這台裝置上。",
    install: "安裝應用程式",
    title: "安裝 TravelKept",
    close: "關閉",
  },
  trip: {
    back: "返回行程列表",
    share: "分享",
    menu: "行程選單",
    selectLogs: "選取紀錄…",
    cameraClocks: "相機時間…",
    importHistory: "匯入位置歷程…",
    keptHistory: (days) => `位置歷程：${days}…`,
    keptUnreadable: "無法讀取",
    rename: "重新命名行程",
    export: "匯出行程",
    delete: "刪除行程",
    toDoCount: (n) => `待辦 · ${String(n)}`,
  },
  cardSize: {
    label: "卡片大小",
    small: "小",
    medium: "中",
    large: "大",
    smallName: "小",
    mediumName: "中",
    largeName: "大",
  },
  add: {
    label: "新增到這個行程",
    button: "新增",
    importPhotos: "匯入照片",
    addPlace: "新增地點",
    addPlaceByHand: "手動新增地點",
    noPhotos: "還沒有照片",
  },
  timeline: {
    label: "每日紀錄",
    day: (n) => `第 ${String(n)} 天`,
  },
  card: {
    note: "筆記",
    edit: "編輯",
    close: "關閉",
    noPoint: "地圖上沒有位置",
    setByYou: "由你設定",
    estimatedCount: (estimated, all) => `${String(all)} 張中有 ${String(estimated)} 張為推估`,
    estimated: "推估",
    toDo: "待辦",
    shiftDays: (shift) => `${shift} 天`,
    inBetween: "中間",
    whyEstimated: {
      neighbours: "這張照片沒有位置資訊。前後拍攝的照片都在這裡，所以也放在這裡。",
      history: "這張照片沒有位置資訊。位置歷程顯示拍攝時你在這裡，所以放在這裡。",
      setTime: "這張照片沒有位置資訊。你設定了這筆紀錄的時間，而該時間前後的照片都在這裡，所以也放在這裡。",
      other: "這張照片沒有位置資訊，由較新版本的應用程式放在這裡。",
    },
  },
  photo: {
    notLoaded: "照片未載入",
    previous: "上一張照片",
    next: "下一張照片",
    label: (n, all, time) => `第 ${String(n)} 張照片，共 ${String(all)} 張，${time}`,
    show: (n, time) => `顯示第 ${String(n)} 張照片，${time}`,
    showEstimated: (n, time) => `顯示第 ${String(n)} 張照片，${time}，推估`,
    viewerClose: "關閉",
  },
  cover: {
    change: "更換封面",
    automatic: "自動",
    groupPhoto: (n, all, stop, time) => `第 ${String(n)} 張照片，共 ${String(all)} 張，${stop}，${time}`,
  },
  nameLookup: {
    label: "自動查詢地名",
    on: "開啟",
    off: "關閉",
    // Fuller than the buttons show, so that Off is not a second button named "關閉" beside the sheet's.
    onName: "開啟自動查詢",
    offName: "關閉自動查詢",
    explanation: "關閉後，應用程式不再自行查詢地名，但你要求查詢時仍會查。",
    keepFailed: "無法在這台裝置上保留這項設定",
    keepFailedOff: "無法在這台裝置上保留這項設定：下次開啟應用程式時，會再自動查詢地名。",
  },
  map: {
    label: "地圖",
    title: "街道與地點",
    attribution: "顯示或隱藏資料來源",
    marker: "地圖標記",
    empty: "你的地點會顯示在這裡",
    plain: "這個瀏覽器無法繪製地圖，因此地點顯示在空白背景上。",
    visits: (place, n) => `${place}，造訪 ${String(n)} 次`,
    stops: (group, n) => `${group}，${String(n)} 個停留點`,
  },
  samePlace: {
    title: "是同一個地點嗎？",
    cancel: "取消",
    confirm: "是同一個地點",
    keepWhich: "要保留哪個名稱？",
  },
};
