import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const addedLocales = ['de', 'ja', 'ko', 'zh']
const expectedActCount = 10
const expectedCommentCount = 23

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

const [privateEnv, localEnv] = await Promise.all([
  readFile('.env', 'utf8').then(parseEnv),
  readFile('.env.local', 'utf8').then(parseEnv),
])
const accessToken = privateEnv.get('supabaseaccesstoken')
const supabaseUrl = localEnv.get('vitesupabaseurl')
const serviceRoleKey = localEnv.get('supabaseservicerolekey')
if (!accessToken || !supabaseUrl || !serviceRoleKey) {
  throw new Error('Required local Supabase settings are missing.')
}

const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const actTranslations = {
  '45c6f0b8-81be-4da1-837c-af79d420d997': {
    de: 'Früh am Morgen gegossen, damit dieser kleine Baum die Sonne von Manabí gut übersteht.',
    ja: '朝早く水をあげて、この小さな木がマナビの強い日差しに負けないようにしました。',
    ko: '마나비의 햇볕을 잘 견디도록 이 작은 나무에 아침 일찍 물을 줬어요.',
    zh: '一早给这棵小树浇水，让它能经受住马纳比的阳光。',
  },
  'ee7af014-85ba-4d8b-9aa4-348853f882d9': {
    de: 'Die Küchenreste des ganzen Monats sind jetzt echter Kompost für Basilikum und Koriander auf dem Balkon.',
    ja: 'ひと月分の野菜くずが、ベランダのバジルとコリアンダーの堆肥になりました。',
    ko: '한 달 동안 모은 음식 껍질을 발코니의 바질과 고수에 쓸 퇴비로 만들었어요.',
    zh: '一个月积攒的厨余已经变成阳台罗勒和香菜的天然堆肥。',
  },
  '3f0013bf-deba-47a5-bc80-f166f29d3d72': {
    de: 'Einkäufe vom Markt im Netzbeutel. Keine Plastiktüten, genug Obst für alle.',
    ja: '市場の買い物はメッシュバッグで。レジ袋なしで、みんなの果物を。',
    ko: '시장 장보기는 망사 가방에 담았어요. 비닐봉지는 없이, 과일은 넉넉하게.',
    zh: '用网袋装市场采购，不用塑料袋，水果大家一起分享。',
  },
  '44ed60e7-620e-49bb-a044-3e5f33a566e9': {
    de: 'Alles gewaschen, flach gedrückt und sortiert – heute Nachmittag geht es zum Recycling im Viertel. Kein Restmüll dazwischen.',
    ja: '洗って、つぶして、分別完了。今日の午後、地域のリサイクル回収へ。普通ごみとは混ぜません。',
    ko: '깨끗이 씻고 납작하게 눌러 분류했어요. 오늘 오후 동네 재활용 수거처에 가져가고 일반 쓰레기와 섞지 않아요.',
    zh: '洗净、压平、分类好了，今天下午送去社区回收点，绝不混进普通垃圾。',
  },
  '4ae3b977-dd11-4fd9-a700-cf81c2dcf3fe': {
    de: 'Mit meiner nachfüllbaren Flasche und dem eigenen Becher am Malecón entlang.',
    ja: '詰め替えボトルとマイカップを持って、マレコンを散歩。',
    ko: '리필 물병과 개인 컵을 챙겨 말레콘을 걸었어요.',
    zh: '带上可重复装水的水瓶和自己的杯子，沿着海滨步道散步。',
  },
  '9826dab7-611b-4adf-b8ae-0d3353aa1e95': {
    de: 'Wir haben ein riesiges Knäuel aus Plastikseilen entfernt, das die Flut nach Piedra Larga gespült hatte – bevor es zurück ins Meer gelangt.',
    ja: '潮に流されピエドラ・ラルガに漂着した大量のプラスチック製ロープを、海に戻る前に回収しました。',
    ko: '밀물이 피에드라 라르가로 밀어온 플라스틱 밧줄 더미를 다시 바다로 돌아가기 전에 치웠어요.',
    zh: '我们在塑料缆绳被潮水带回海里之前，及时清理了它们在皮埃德拉拉尔加留下的大团缠绕物。',
  },
  'affd70e1-8c3b-472e-bbd2-bc6ed8f4abba': {
    de: 'Am Morgen lag Plastik am Ufer von Playa El Murciélago. Wir haben einen ganzen Sack voll gesammelt.',
    ja: '朝のプラヤ・エル・ムルシエラゴの浜辺にはプラスチックごみが。袋いっぱいに拾いました。',
    ko: '아침에 플라야 엘 무르시에라고 해변에 플라스틱이 밀려와 한 봉지 가득 주웠어요.',
    zh: '清晨的埃尔穆尔谢拉戈海滩边散落着塑料垃圾，我们装满了一整袋。',
  },
  'd87c3e6b-be55-4e79-8d8e-044a2e9f7cdd': {
    de: 'Ich fülle meinen Thermobecher im Café auf, statt eine Plastikflasche zu kaufen. Jeder Nachfüllstopp zählt.',
    ja: 'ペットボトルを買わずに、カフェでマイボトルに補充。ひとつひとつが大切。',
    ko: '플라스틱병을 사는 대신 카페에서 텀블러를 채웠어요. 작은 실천도 쌓이면 달라져요.',
    zh: '在咖啡馆给保温杯续水，不买一次性塑料瓶。每次续装都很重要。',
  },
  'ab1b53f8-7154-4cbb-a11b-7798510c57f1': {
    de: 'Ein kurzer Spaziergang am Barbasquillo-Strand – dabei haben wir ein ganzes Glas voller Mikroplastik und versteckter Flaschendeckel gesammelt.',
    ja: 'バルバスキージョを少し歩いて、砂に隠れたマイクロプラスチックやキャップを瓶いっぱい集めました。',
    ko: '바르바스키요를 잠깐 걸으며 모래에 숨은 미세 플라스틱과 병뚜껑을 한 병 가득 모았어요.',
    zh: '在巴르바斯基约海滩散步时，我们把藏在沙里的微塑料和瓶盖装满了一整罐。',
  },
  'd811ad0c-be88-4144-b097-6db8a9b29325': {
    de: 'Bei der Mittagshitze in Manta haben wir frisches, sauberes Wasser für die Vierbeiner aus der Nachbarschaft in den Schatten gestellt. Er war sofort da!',
    ja: 'マンタの昼の暑さの中、近所のわんこたちのために日陰に新鮮な水を置きました。すぐに来てくれました！',
    ko: '만타의 한낮 더위에 동네 강아지들을 위해 그늘에 깨끗한 물을 놓았어요. 금세 찾아왔답니다!',
    zh: '曼塔正午的阳光很烈，我们在阴凉处给附近的小狗放了新鲜干净的水。它很快就来了！',
  },
}

const impactByCategory = {
  clean_water: {
    de: 'Wasser gut behütet', ja: '水を大切に', ko: '소중한 물 돌보기', zh: '珍惜每一滴水',
  },
  beach_street: {
    de: 'Sauberer Strand', ja: 'きれいな海辺', ko: '깨끗해진 해변', zh: '海岸更洁净',
  },
  zero_waste: {
    de: 'Weniger Abfall', ja: 'ごみを減らそう', ko: '쓰레기 줄이기', zh: '减少浪费',
  },
  good_deed: {
    de: 'Gutes für die Nachbarschaft', ja: '地域へのやさしさ', ko: '이웃을 위한 따뜻한 마음', zh: '温暖社区的善意',
  },
}

const commentTranslations = {
  '¡Se ven súper verdes esas plantas! Quiero empezar el mío este fin de semana.': {
    de: 'Die Pflanzen sehen so schön grün aus! Dies Wochenende fange ich auch an.',
    ja: '植物がとても青々していますね！今週末、私も始めてみます。',
    ko: '식물들이 정말 싱싱해 보여요! 이번 주말에 저도 시작해 볼래요.',
    zh: '这些植物长得真绿！这个周末我也要开始做堆肥。',
  },
  'Albahaca fresca con vista al mar, qué lujo 🌿': {
    de: 'Frisches Basilikum mit Meerblick – wie schön 🌿',
    ja: '海を眺めながら新鮮なバジルなんて、最高ですね 🌿',
    ko: '바다를 보며 신선한 바질이라니, 정말 좋네요 🌿',
    zh: '海景配新鲜罗勒，真是太惬意了 🌿',
  },
  'Así les ahorramos muchísimo tiempo a los recicladores, excelente hábito.': {
    de: 'So sparen wir den Recyclinghelfern viel Zeit – eine tolle Gewohnheit.',
    ja: 'こうすればリサイクル担当の方の時間を大きく節約できますね。素敵な習慣です。',
    ko: '이렇게 하면 재활용 수거하시는 분들의 시간을 많이 아낄 수 있겠어요. 좋은 습관이에요.',
    zh: '这样能为回收工作人员节省很多时间，真是个好习惯。',
  },
  'Súper ordenado ese patio, inspiración total.': {
    de: 'Der Hof ist wunderbar ordentlich – richtig inspirierend.',
    ja: 'とてもきれいに整った庭ですね。見習いたいです。',
    ko: '마당이 정말 깔끔하네요. 좋은 영감을 받았어요.',
    zh: '院子收拾得真整齐，太有启发了。',
  },
  'Eso suele atrapar tortugas marinas, gracias por sacarlo a tiempo 🙌': {
    de: 'Darin verfangen sich oft Meeresschildkröten. Danke, dass ihr es rechtzeitig entfernt habt 🙌',
    ja: 'ウミガメがよく絡まってしまうものですね。間に合うように取り除いてくれてありがとう 🙌',
    ko: '바다거북이 자주 걸리는 것들이에요. 제때 치워 주셔서 고마워요 🙌',
    zh: '海龟常会被这些东西缠住，谢谢你们及时清理 🙌',
  },
  '¡Tremendo rescate costero! Piedra Larga se lo merece.': {
    de: 'Was für ein Einsatz an der Küste! Piedra Larga hat das verdient.',
    ja: '海岸を守る素晴らしい活動！ピエドラ・ラルガも喜んでいますね。',
    ko: '정말 멋진 해안 정화 활동이에요! 피에드라 라르가가 깨끗해졌네요.',
    zh: '太棒的海岸守护行动了！皮埃德拉拉尔加值得拥有这样的洁净。',
  },
  'Qué lindo detalle para el barrio.': {
    de: 'Was für eine schöne Geste für die Nachbarschaft.',
    ja: '地域への素敵な心遣いですね。',
    ko: '동네를 위한 참 따뜻한 마음이에요.',
    zh: '为社区做了件暖心的事。',
  },
  'Me apunto para la próxima jornada 🙌': {
    de: 'Beim nächsten Einsatz bin ich dabei 🙌',
    ja: '次の活動には私も参加します 🙌',
    ko: '다음 활동에는 저도 함께할게요 🙌',
    zh: '下次活动我也参加 🙌',
  },
  'El parque se disfruta más cuando lo cuidamos juntos.': {
    de: 'Der Park macht mehr Freude, wenn wir gemeinsam auf ihn achten.',
    ja: 'みんなで大切にすると、公園がもっと心地よい場所になりますね。',
    ko: '함께 가꾸면 공원을 더 즐겁게 누릴 수 있어요.',
    zh: '大家一起爱护，公园会变得更宜人。',
  },
  'Llevo mi canasta la próxima semana 🧺': {
    de: 'Nächste Woche bringe ich meinen Korb mit 🧺',
    ja: '来週は自分のかごを持っていきます 🧺',
    ko: '다음 주에는 제 장바구니를 가져갈게요 🧺',
    zh: '下周我会带上自己的篮子 🧺',
  },
  'Por aquí pasamos el sábado. Gracias por cuidar nuestra orilla.': {
    de: 'Am Samstag waren wir auch hier. Danke, dass ihr unsere Küste schützt.',
    ja: '土曜日にここを通りました。海辺を大切にしてくれてありがとう。',
    ko: '토요일에 저희도 이곳을 지나갔어요. 우리 해변을 돌봐 주셔서 고마워요.',
    zh: '我们周六也来过这里。谢谢你们守护我们的海岸。',
  },
  'Una botella a la vez, así se hace.': {
    de: 'Eine Flasche nach der anderen – genau so geht es.',
    ja: 'ボトルひとつから。そうやって続けていきましょう。',
    ko: '물병 하나씩, 이렇게 실천하면 돼요.',
    zh: '从一只水瓶做起，就是这样。',
  },
  '¡Qué lindo ver esa playa más limpia! La brisa ya se siente distinta ❄️': {
    de: 'Wie schön, diesen saubereren Strand zu sehen! Die Brise fühlt sich schon anders an ❄️',
    ja: '浜辺がきれいになってうれしい！潮風まで違って感じます ❄️',
    ko: '해변이 깨끗해진 모습을 보니 참 좋아요! 바람까지 달라진 것 같아요 ❄️',
    zh: '看到海滩变干净真开心！海风好像都不一样了 ❄️',
  },
  'Tarqui tiene mercado bonito y cada vez menos fundas. ¡Vamos!': {
    de: 'Der Markt von Tarqui ist wunderschön, und es gibt immer weniger Plastiktüten. Weiter so!',
    ja: 'タルキ市場は素敵で、レジ袋もどんどん減っていますね。この調子！',
    ko: '타르키 시장은 참 좋아요. 비닐봉지도 점점 줄고 있어요. 계속해요!',
    zh: '塔尔基市场真不错，塑料袋也越来越少了。继续加油！',
  },
  'Justo pasé por el Malecón hoy. Grande ese hábito 💧': {
    de: 'Ich war heute gerade am Malecón. Tolle Gewohnheit 💧',
    ja: '今日ちょうどマレコンを通りました。素敵な習慣ですね 💧',
    ko: '오늘 마침 말레콘을 지나갔어요. 좋은 습관이네요 💧',
    zh: '我今天刚好经过海滨步道。这个习惯真棒 💧',
  },
  'Ese arbolito nos dará sombra a todos. Buen gesto 🌱': {
    de: 'Dieser kleine Baum wird uns allen Schatten spenden. Eine schöne Geste 🌱',
    ja: 'この小さな木が、いつかみんなに木陰をくれますね。素敵な行いです 🌱',
    ko: '이 작은 나무가 자라면 우리 모두에게 그늘을 주겠네요. 좋은 실천이에요 🌱',
    zh: '这棵小树长大后会为大家遮阴，真是暖心的举动 🌱',
  },
  'Qué buen dato que recarguen sin problema por la Flavio Reyes.': {
    de: 'Gut zu wissen, dass man an der Flavio Reyes problemlos auffüllen kann.',
    ja: 'フラビオ・レイエス通りで気軽に補充できると知れてよかったです。',
    ko: '플라비오 레예스 거리에서 편하게 물을 채울 수 있다니 좋은 정보네요.',
    zh: '很高兴知道在弗拉维奥·雷耶斯大道可以方便地续水。',
  },
  'Yo ya no salgo de casa sin mi termo frío.': {
    de: 'Ohne meine gekühlte Trinkflasche gehe ich nicht mehr aus dem Haus.',
    ja: '冷たい飲み物を入れたマイボトルなしでは出かけなくなりました。',
    ko: '저는 이제 시원한 텀블러 없이는 집을 나서지 않아요.',
    zh: '我现在出门一定会带上装着冰饮的保温杯。',
  },
  'Las tapitas son lo que más aparece cerca de las rocas, tremendo trabajo ❄️': {
    de: 'Bei den Felsen liegen besonders viele Deckel – großartige Arbeit ❄️',
    ja: '岩場の近くはキャップが特に多いですね。本当にお疲れさま ❄️',
    ko: '바위 근처에 병뚜껑이 특히 많죠. 정말 수고하셨어요 ❄️',
    zh: '岩石附近最容易发现瓶盖，做得太棒了 ❄️',
  },
  '¡Qué buena idea llevar frasco reutilizado para lo más pequeño!': {
    de: 'Was für eine gute Idee, ein wiederverwendetes Glas für die kleinsten Teile mitzunehmen!',
    ja: '小さなごみ用に再利用できる瓶を持っていくなんて、いいアイデアですね！',
    ko: '작은 쓰레기를 담으려고 재사용 병을 챙기다니 정말 좋은 생각이에요!',
    zh: '带上可重复使用的罐子来装细小垃圾，真是好主意！',
  },
  '¡Ese gesto vale oro! En mi cuadra también pusimos uno afuera.': {
    de: 'Diese Geste ist Gold wert! Bei uns im Viertel haben wir auch eine Schale rausgestellt.',
    ja: '本当にありがたい心遣い！私の通りでも外に水を置きました。',
    ko: '정말 값진 배려예요! 저희 골목에도 물그릇을 밖에 놓았어요.',
    zh: '这份善意太珍贵了！我们那条街也在外面放了一碗水。',
  },
  'Qué carita tan feliz tomando agua fresca ❄️': {
    de: 'Wie glücklich er beim Trinken von frischem Wasser aussieht ❄️',
    ja: '新鮮な水を飲んで、とっても幸せそうな顔ですね ❄️',
    ko: '시원한 물을 마시며 정말 행복해 보여요 ❄️',
    zh: '喝着清凉的水，表情看起来好开心 ❄️',
  },
  'Pequeños detalles que cambian el día entero.': {
    de: 'Kleine Gesten, die den ganzen Tag schöner machen.',
    ja: '小さな心遣いが、一日をまるごと明るくしますね。',
    ko: '작은 배려가 하루 전체를 바꿔요.',
    zh: '小小的举动，也能让一整天变得更好。',
  },
}

function escapeSql(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function validateLocaleMap(map, context) {
  if (!map || addedLocales.some((locale) => typeof map[locale] !== 'string' || !map[locale].trim())) {
    throw new Error(`Missing translation for a live ${context}.`)
  }
}

async function readRows(table, columns) {
  const { data, error } = await supabase.from(table).select(columns).order('id', { ascending: true })
  if (error) throw new Error(`Could not read live ${table}: ${error.code ?? 'database error'}`)
  return data ?? []
}

async function runSql(query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`The live translation merge failed with HTTP ${response.status}.`)
  return response.json().catch(() => null)
}

const acts = await readRows('purity_acts', 'id,author_name,category,translations,impact_badges')
const comments = await readRows('purity_comments', 'id,body,translations')
if (acts.length !== expectedActCount || comments.length !== expectedCommentCount) {
  throw new Error(`Live content count changed; expected ${expectedActCount} acts and ${expectedCommentCount} comments.`)
}

const actValues = acts.map((act) => {
  const translations = actTranslations[act.id]
  if (!translations) throw new Error('A live act is missing its hand-reviewed translation map.')
  validateLocaleMap(translations, 'act')
  const impact = impactByCategory[act.category]
  if (!impact) throw new Error('A live act has an unsupported category.')
  validateLocaleMap(impact, 'impact badge')
  return `(${escapeSql(act.id)}::uuid, ${escapeSql(JSON.stringify(translations))}::jsonb, ${escapeSql(JSON.stringify(impact))}::jsonb)`
})
const commentValues = comments.map((comment) => {
  const translations = commentTranslations[comment.body]
  if (!translations) throw new Error('A live comment is missing its hand-reviewed translation map.')
  validateLocaleMap(translations, 'comment')
  return `(${escapeSql(comment.id)}::uuid, ${escapeSql(JSON.stringify(translations))}::jsonb)`
})

await runSql(`
  update public.purity_acts as acts
  set translations = coalesce(acts.translations, '{}'::jsonb) || incoming.translations,
      impact_badges = coalesce(acts.impact_badges, '{}'::jsonb) || incoming.impact_badges
  from (values ${actValues.join(',\n')}) as incoming(id, translations, impact_badges)
  where acts.id = incoming.id;
`)
await runSql(`
  update public.purity_comments as comments
  set translations = coalesce(comments.translations, '{}'::jsonb) || incoming.translations
  from (values ${commentValues.join(',\n')}) as incoming(id, translations)
  where comments.id = incoming.id;
`)

const [verifiedActs, verifiedComments] = await Promise.all([
  readRows('purity_acts', 'id,translations,impact_badges'),
  readRows('purity_comments', 'id,translations'),
])
const complete = (value) => addedLocales.every((locale) => typeof value?.[locale] === 'string' && value[locale].trim())
if (verifiedActs.length !== expectedActCount || verifiedComments.length !== expectedCommentCount
  || verifiedActs.some((act) => !complete(act.translations) || !complete(act.impact_badges))
  || verifiedComments.some((comment) => !complete(comment.translations))) {
  throw new Error('Post-write verification found an incomplete 8-language backfill.')
}

console.log(`PASS: merged DE/JA/KO/ZH translations into ${verifiedActs.length} posts, ${verifiedComments.length} comments, and ${verifiedActs.length} impact badges; existing JSONB keys and all other columns preserved.`)
