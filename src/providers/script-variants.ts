/**
 * The other Chinese script of a search's text (spec/features/map.md, "By name", "Traditional and
 * Simplified Chinese find the same place"). The search service knows a place by its map data's
 * name, often in one script only, so a name typed in the other script is searched for as well.
 * A table of common characters, converted one for one: enough for place names, with no
 * dictionary to load.
 */

/** Traditional then Simplified, two characters to a pair. */
const PAIRS = `
萬万 與与 專专 業业 叢丛 東东 絲丝 兩两 嚴严 喪丧 個个 豐丰 臨临 為为 麗丽 舉举 義义 烏乌 樂乐
喬乔 習习 鄉乡 書书 買买 亂乱 爭争 於于 虧亏 雲云 亞亚 產产 畝亩 親亲 億亿 僅仅 從从 侖仑 倉仓
儀仪 們们 價价 眾众 優优 會会 傘伞 偉伟 傳传 傷伤 倫伦 偽伪 體体 餘余 傭佣 俠侠 侶侣 偵侦 側侧
僑侨 儂侬 儉俭 債债 傾倾 僕仆 償偿 儲储 兒儿 兌兑 黨党 蘭兰 關关 興兴 養养 獸兽 內内 岡冈 冊册
寫写 軍军 農农 馮冯 衝冲 決决 況况 凍冻 淨净 涼凉 減减 幾几 鳳凤 憑凭 凱凯 擊击 劃划 劉刘 則则
剛刚 創创 刪删 別别 劑剂 劍剑 劇剧 勸劝 辦办 務务 動动 勵励 勁劲 勞劳 勢势 勳勋 勻匀 匯汇 區区
醫医 華华 協协 單单 賣卖 盧卢 衛卫 卻却 廠厂 廳厅 歷历 厲厉 壓压 廁厕 廂厢 縣县 參参 雙双 發发
變变 敘叙 疊叠 葉叶 號号 嘆叹 呂吕 嗎吗 啟启 吳吴 員员 聽听 鳴鸣 響响 噸吨 喚唤 圍围 園园 圓圆
圖图 團团 國国 聖圣 壩坝 場场 塊块 堅坚 壇坛 壞坏 墳坟 墜坠 壟垄 壘垒 墾垦 執执 報报 塢坞 塵尘
壽寿 處处 備备 復复 夠够 頭头 夾夹 奪夺 奮奋 獎奖 婦妇 媽妈 嬌娇 孫孙 學学 寧宁 寶宝 實实 寵宠
審审 憲宪 宮宫 寬宽 賓宾 寢寝 對对 尋寻 導导 將将 爾尔 嘗尝 層层 屬属 屆届 嶼屿 歲岁 島岛 嶺岭
嶽岳 崗岗 峽峡 巖岩 巔巅 鞏巩 幣币 帥帅 師师 帳帐 帶带 幫帮 庫库 廬庐 慶庆 廢废 廣广 應应 廟庙
龐庞 廚厨 開开 異异 棄弃 張张 彌弥 彎弯 歸归 當当 錄录 徹彻 徑径 後后 憶忆 懷怀 態态 憐怜 總总
戀恋 惡恶 悶闷 驚惊 慘惨 憤愤 懶懒 戲戏 戰战 擴扩 掃扫 揚扬 擾扰 撫抚 拋抛 搶抢 護护 擔担 擁拥
攔拦 撥拨 擇择 掛挂 擋挡 擠挤 揮挥 損损 換换 據据 攝摄 擺摆 攜携 搖摇 數数 鬥斗 斷断 無无 舊旧
時时 曠旷 暢畅 曉晓 暫暂 曆历 朧胧 術术 機机 殺杀 雜杂 權权 條条 來来 楊杨 極极 構构 槍枪 楓枫
櫃柜 檸柠 樞枢 標标 棧栈 欄栏 樹树 棲栖 樣样 橋桥 樁桩 夢梦 檢检 樓楼 欖榄 歐欧 殘残 毀毁 氣气
漢汉 湯汤 溝沟 滬沪 瀋沈 潔洁 灑洒 澆浇 濁浊 測测 濟济 渾浑 濃浓 濤涛 淵渊 漁渔 漲涨 滲渗 溫温
遊游 灣湾 濕湿 潰溃 滿满 濾滤 瀉泻 澤泽 淺浅 漿浆 瀏浏 灘滩 灃沣 瀾澜 潛潜 瀘泸 濱滨 灤滦 灕漓
煉炼 爐炉 燈灯 燭烛 煙烟 煩烦 燒烧 熱热 燦灿 爛烂 營营 燙烫 愛爱 牆墙 狀状 猶犹 獄狱 獅狮 獨独
狹狭 獵猎 貓猫 獻献 環环 現现 瑪玛 璽玺 瓏珑 瓊琼 畫画 疇畴 療疗 瘋疯 鹽盐 監监 蓋盖 盤盘 礦矿
碼码 磚砖 礎础 確确 碩硕 礙碍 禮礼 禪禅 離离 種种 積积 稱称 穩稳 窮穷 競竞 筆笔 築筑 簽签 簡简
籃篮 糧粮 紅红 紀纪 約约 級级 紡纺 紋纹 線线 練练 組组 細细 織织 終终 經经 結结 給给 絡络 絕绝
統统 綠绿 維维 綜综 網网 緣缘 編编 緩缓 縮缩 繩绳 繪绘 繡绣 續续 罰罚 羅罗 聯联 聲声 職职 肅肃
脈脉 腦脑 腳脚 膽胆 臉脸 艦舰 藝艺 節节 蘇苏 蘋苹 莊庄 葦苇 薦荐 藥药 萊莱 蓮莲 蕩荡 藍蓝 蘆芦
蘿萝 螢萤 蟲虫 蠶蚕 補补 裝装 製制 襪袜 見见 觀观 規规 視视 覽览 覺觉 觸触 計计 訂订 認认 討讨
讓让 訓训 議议 記记 講讲 許许 論论 設设 訪访 證证 評评 識识 詞词 試试 詩诗 誠诚 話话 誕诞 該该
詳详 語语 說说 請请 諸诸 課课 誰谁 調调 談谈 謝谢 謠谣 譜谱 譚谭 誼谊 豬猪 貝贝 負负 財财 貢贡
貨货 貧贫 購购 貿贸 費费 賀贺 資资 賈贾 賞赏 賴赖 贈赠 贊赞 贛赣 趕赶 趙赵 躍跃 踐践 蹤踪 軌轨
軒轩 轉转 輪轮 軟软 輕轻 載载 較较 輔辅 輝辉 輸输 轄辖 轎轿 轟轰 辭辞 邊边 遼辽 達达 遷迁 過过
邁迈 運运 還还 這这 進进 遠远 違违 連连 遲迟 適适 選选 遺遗 遙遥 郵邮 鄧邓 鄭郑 鄰邻 鄒邹 醬酱
釀酿 釋释 裡里 針针 釣钓 鈴铃 鉛铅 銀银 銅铜 銷销 鋪铺 鋼钢 錢钱 錦锦 錫锡 鍋锅 鍵键 鎮镇 鎌镰
櫻樱 門门 閘闸 聞闻 闡阐 闕阙 鐘钟 鐵铁 鑄铸 鑒鉴 鑽钻 閃闪 閉闭 問问 閒闲 間间 閣阁 閩闽 閱阅 闊阔 闖闯 隊队 陽阳 陰阴 陣阵
階阶 際际 陸陆 陳陈 陝陕 隨随 險险 隱隐 隴陇 隸隶 雖虽 雞鸡 難难 霧雾 靈灵 靜静 韓韩 頁页 頂顶
項项 順顺 須须 預预 領领 頻频 題题 額额 顏颜 頤颐 願愿 類类 顧顾 顯显 風风 飛飞 飯饭 飲饮 飾饰
館馆 饅馒 饒饶 駐驻 駕驾 駱骆 驗验 騎骑 驛驿 髮发 鬆松 魚鱼 魯鲁 鮮鲜 鯉鲤 鯨鲸 鳥鸟 鴨鸭 鴻鸿
鵝鹅 鶴鹤 鷹鹰 麥麦 黃黄 點点 齊齐 齒齿 龍龙 龜龟 臺台 蘊蕴 壺壶 瀧泷 澀涩 麵面 莖茎 豎竖 嶗崂
淪沦 鄲郸 廈厦 蕪芜 灩滟 滷卤 瑤瑶 窯窑 澗涧 輿舆 藹蔼 縉缙 紹绍
`;

/**
 * Simplified characters that are also Traditional ones, or stand for several: 后 is 後 and the
 * 后 of 皇后, 台 is 臺 and 台. Converted only toward Simplified, never back, so a name is not made
 * wrong.
 */
const SEVERAL_TRADITIONAL = new Set(Array.from("后台里干斗沈游制松面余发历汇几云叶"));

const toSimplified = new Map<string, string>();
const toTraditional = new Map<string, string>();
for (const pair of PAIRS.split(/\s+/)) {
  const [traditional, simplified] = Array.from(pair);
  if (traditional === undefined || simplified === undefined || traditional === simplified) continue;
  toSimplified.set(traditional, simplified);
  if (!SEVERAL_TRADITIONAL.has(simplified) && !toTraditional.has(simplified)) toTraditional.set(simplified, traditional);
}

const convert = (text: string, table: ReadonlyMap<string, string>) => Array.from(text).map((c) => table.get(c) ?? c).join("");

/**
 * The text as typed, then its form in the other script when it has one: Simplified when any
 * character converts that way (text mixing both scripts included), else Traditional. Text with
 * no Chinese character that differs between the scripts gives only itself.
 */
export function scriptVariants(text: string): string[] {
  const simplified = convert(text, toSimplified);
  const other = simplified !== text ? simplified : convert(text, toTraditional);
  return other !== text ? [text, other] : [text];
}
