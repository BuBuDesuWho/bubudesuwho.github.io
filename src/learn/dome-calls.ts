// What the crowd shouts, from unofficial fan guides: what the singers are on, then the shout. Only calls a guide
// prints are here, and none was written for this show. Made from the notes in plans/road-to-dome.md.

export interface Calls { guide: string; calls: [cue: string, shout: string][] }

export const CALLS: Record<string, Calls> = {
  'snow-halation': {
    guide: 'https://lovelivecall.hatenablog.com/entry/snow_halation',
    calls: [
      ['とまらない な・ぜ', 'な・ぜ (na-ze)'],
      ['名前をつけようか', 'Snow halation'],
      ['どこでも Fly high', 'Fly high, and jump'],
      ['大きくなりすぎた', 'True emotion'],
    ],
  },
  'open-the-g-te': {
    guide: 'https://lovelivecall.hatenablog.com/entry/open_the_gate',
    calls: [
      ['Wow wow wow', 'Wow wow wow, along with the cast'],
      ['スタンバイ OK!', 'OK!'],
      ['充電満タン！', '満タン！ (mantan!)'],
      ['もっと進むよ', 'もっと叶えよう (motto kanaeyou)'],
      ['指と指を重ね', 'Clap with the beat'],
    ],
  },
  'colorful-dreams-colorful-smiles': {
    guide: 'https://lovelivecall.hatenablog.com/entry/colorful_dreams_colorful_smiles',
    calls: [
      ['夢を奏でよう Rainbow World', 'Colorful World! Colorful! Colorful Dreams! Colorful! Yeah!! Ah… Get Set Go!'],
      ['走りだした Days', '走りだした Days (hashiridashita Days)'],
      ['高鳴り感じてる？', '…I feel the same as you…!'],
      ['歌おう', 'Together!'],
      ['一緒に さぁ', 'いくよ、せーの！ (ikuyo, seeno!), then Ah～'],
      ['Dream on!! 夢と夢', 'Yeah!'],
      ['Fly! High!', 'Fly! High! right after each word'],
      ['続く空へ', 'Everybody! Draw! Dream!'],
      ['Sky! High!', 'Sky! High!'],
      ['ほら輝くよ', 'Ah'],
      ['果てない New Stories', 'We all together!'],
      ['希望を感じて', 'We feel the same as you!!'],
      ['あの日描いたより', 'Go on!'],
      ['La la la…', 'La la la… Yeah!!'],
    ],
  },
  'borarara': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/%cb%cd%a4%e9%a4%ceLIVE%20%b7%af%a4%c8%a4%ceLIFE',
    calls: [
      ['一緒だってば ずっとね', '一緒だってば ずっとね'],
      ['きらきら…キラキラ', 'Hi! Hi! Hi! Hi!'],
      ['だいすき…ダイスキ', 'Hi! Hi! Hi! Hi! yeah!'],
    ],
  },
  'tokimeki-runners': {
    guide: 'https://niji-no-kiseki.hatenablog.com/entry/2025/09/14/212754',
    calls: [
      ['ワクワク叶える', 'FuFu-! … Fuwa!×4'],
      ['奇跡と思うんだよ', 'Hi! Hi! … FuFu-!'],
      ['さあみんなも！', 'Yeah!!'],
    ],
  },
  'kimikoko': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-ナンバリング/君のこころは輝いてるかい/',
    calls: [
      ['わからないままで', 'なんとかなるさと (nantoka naru sa to)'],
      ['後から悔しいよ', 'だねっ (da ne)'],
      ['でもねおもしろそう', 'なんとかなるかも (nantoka naru kamo)'],
    ],
  },
  'ryouran-victory-road': {
    guide: 'https://niji-no-kiseki.hatenablog.com/entry/2025/09/18/152441',
    calls: [
      ['道の先へ', '走りぬけろ！ (hashirinukero!)'],
      ['繚乱！虹ヶ咲！', '繚乱！虹ヶ咲！'],
      ['うー！せーの！', '繚乱！虹ヶ咲！ ×3'],
    ],
  },
  'todohoshi': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-ナンバリング/届かない星だとしても/',
    calls: [
      ['Uh…', '1, 2, サンシャイン！！ (sanshain!!)'],
      ['そんな想いかな', 'Clap 2, then 3, then 5'],
      ['やあやあ巻きこんじゃえ', 'やあ！ (yaa!)'],
      ['ムリでも試してよ', 'OH NO!'],
      ['届かない', 'Star light, I hope you'],
      ['さあさあ踊ろうよ', 'さあ！ (saa!)'],
      ['眠れない', 'Bad night, I miss you'],
      ['起きちゃえば, break', 'Clap along, then 1, 2, サンシャイン！！'],
    ],
  },
  'mirai-harmony': {
    guide: 'https://niji-no-kiseki.hatenablog.com/entry/2025/09/15/173408',
    calls: [
      ['Intro', 'Brand New Brand New World…!!'],
      ['ギュッとずっと', 'Ah'],
      ['虹が待ってるよ', 'Oh Brand New World'],
      ['色が増えていく', '広がっていく (hirogatte iku)'],
      ['奇跡を信じていくよ', 'Wish wish, wish wish!!'],
      ['そう心のまま', '楽しみだね (tanoshimi da ne)'],
    ],
  },
  'miraboku': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-アニメ関連cd/未来の僕らは知ってるよ/',
    calls: [
      ['夢を叫ぼうか', '希望でいっぱいの (kibou de ippai no)'],
      ['楽しいんだそれが', 'ずっと一緒に行こう (zutto issho ni ikou)'],
      ['チャンスをつかまえて', 'I live, I live Love Live! days!!'],
      ['光る風になろう', 'We got dream'],
    ],
  },
  'suki-for-you-dream-for-you': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-others/suki-for-you-dream-for-you/',
    calls: [
      ['ここで', 'Dance & Step'],
      ['最高の', 'ステージ (suteeji)'],
      ['笑顔で', 'ジャンプ (janpu)'],
      ['一緒に楽しもう', 'Let\'s go!!, just before it'],
      ['After the chorus', 'Pa-PaRa Pa-Pa-Pa Do Yeah!'],
      ['はい / よし', 'yeah!'],
    ],
  },
  'landing': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-aqours-club/landing-action-yeah/',
    calls: [
      ['一緒に / もっと高くね', 'Jump! (short), then Jump! (long)'],
      ['カラダもキモチも', 'Yeah!!, then Fu·FuFu-!'],
      ['メチャクチャでも', '踊ろう (odorou)'],
    ],
  },
  'just-believe': {
    guide: 'https://lovelivecall.hatenablog.com/entry/just_believe',
    calls: [
      ['Just believe!!!', 'Just believe!!! the second time'],
      ['風に乗って', '3, 2, 1 We go!'],
      ['After the chorus', 'Wow wow wow…'],
      ['一人の夢じゃないね, last time', 'Uh～ Yeah!!'],
      ['Ending', 'Wow wow wow… / LaLaLa…'],
    ],
  },
  'start': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/START%3aDASH%21%21',
    calls: [
      ['Hey,hey,hey,START:DASH!!', 'Hey,hey,hey,START:DASH!!'],
      ['始まりの鼓動', 'はーいはーいはいはいはいはい'],
      ['泣くだけの君じゃない', 'FuFu, Fuwa×4'],
      ['きっと / 君の / チカラ', 'きっと・夢の・いまを (kitto, yume no, ima wo)'],
      ['それは / 遠い / カケラ', 'それは・夢の・だけど (sore wa, yume no, dakedo)'],
    ],
  },
  'wake-up-challenger': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-others/wake-up-challenger/',
    calls: [
      ['きっと変わってる', 'Hey! Come on!! Dreaming! Come on!!'],
      ['天才的な', 'Hey!'],
      ['楽観でユメ見たら', '見よういっぱい (miyou ippai)'],
      ['ミライは明るいよね', 'ミライきらきらってる (mirai kirakiratteru)'],
      ['コートのポケットの中', 'しまっといて (shimattoite)'],
      ['冬まで忘れちゃって', 'ずっと忘れちゃいな (zutto wasurechaina)'],
      ['All right!', 'Wake up, Challenger!!'],
    ],
  },
  'aozora': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-アニメ関連cd/青空jumping-heart/',
    calls: [
      ['新しい扉を', 'もっと (motto)'],
      ['隠してるの', 'Let\'s go!'],
      ['ほら', 'いっしょにね！ (issho ni ne!)'],
      ['My Story', 'さあっいまだ (saa imada)'],
      ['はじまった時の', 'Sunshine Story'],
      ['My Future', 'さあっどこへ (saa doko e)'],
      ['変えたいと思う', 'Sunshine mission'],
    ],
  },
  'wachu-gonna-do': {
    guide: 'https://lovelivecall.hatenablog.com/entry/what_you_gonna_do',
    calls: [
      ['知恵熱フィーバーおっとっと', 'Hi!×6 HiHiHi!'],
      ['あいにーじゅー / びーはっぴー', 'ちゅぴちゅぴちゅー (chupi chupi chuu)'],
      ['楽しいお年頃', 'Yes'],
      ['意味がある', 'オーエス！オーエス！ (ooesu! ooesu!)'],
      ['全身 / 全力', 'Hey'],
      ['いちについて！', 'よーいどん！ (yooi don!)'],
      ['あぶらかたぶら', 'ちちんぷいぷい (chichin puipui)'],
      ['上向いて笑い飛ばせ', 'あっちむいてほい！ (acchi muite hoi!)'],
      ['「誰のこと？」', 'ヒトリダケナンテエラベナイヨー (hitori dake nante erabenai yo)'],
      ['離さないよ', 'よいしょ よいしょ (yoisho yoisho)'],
      ['だれのせいなの？そう、', 'みんな！ (minna!)'],
    ],
  },
  'hop-step-waai': {
    guide: 'https://aqoursuca.jimdofree.com/コール表-aqours-club/ホップ-ステップ-ワーイ/',
    calls: [
      ['楽しいセカイへの旅だよ', 'ワーイ！ (waai!)'],
      ['走ったら', 'ワーイ！ (waai!)'],
      ['Before the last part', 'ホップ・ステップ・ワーイ！'],
    ],
  },
  'no-brand-girls': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/No%20brand%20girls',
    calls: [
      ['Oh yeah!', 'Oh yeah! right after them'],
      ['No brand', 'Do you know?'],
      ['ここで出会うために', 'Yes, I know!'],
      ['目指す場所は / いまより高く', '高い (takai) / どこまで？ (doko made?)'],
      ['はなさないから', '持って (motte) / ぎゅっと (gyutto)'],
      ['壊せる / 倒せる', 'Hi Hi Hi'],
      ['チカラを出してよ', 'Hi ×8'],
      ['No good', 'hurry-up!'],
      ['叶う想い', 'Yes, I go!'],
      ['願う場所は / まだまだ遠く', '遠い (tooi) / どこかな？ (doko kana?)'],
      ['背伸びのキミと', '今日の (kyou no) / ぐっと (gutto)'],
      ['Ending', 'Oh yeah! 全身全霊！ (zenshin zenrei!)'],
    ],
  },
  'kira-kira-sensation': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/KiRa%2dKiRa%20Sensation%21',
    calls: [
      ['Intro and breaks', 'Hey! ×8'],
      ['夢は夢は終わらない', 'Hi! Hi! 夢は夢は終わらない'],
      ['光の中で踊ろうよ', 'Hi! Hi! in the last part'],
    ],
  },
  'sore-wa-bokutachi-no-kiseki': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/%a4%bd%a4%ec%a4%cf%cb%cd%a4%bf%a4%c1%a4%ce%b4%f1%c0%d7',
    calls: [
      ['負けない', 'こころで (kokoro de)'],
      ['力の限り走るんだ', 'Chance for me! Chance for you!'],
      ['あきらめないで走るんだ', 'Dance with me! Dance with you!'],
      ['輝く', '瞳は (hitomi wa)'],
      ['信じてた, after the second chorus', 'Hi! Hi! 最後まで駆け抜けるよ！ (saigo made kakenukeru yo)'],
    ],
  },
  'aspire': {
    guide: 'https://lovelivecall.hatenablog.com/entry/aspire',
    calls: [
      ['Get back Get back', 'Get back Get back Let\'s take your power back'],
      ['Break out Break out', 'Break out Break out Everybody! Break out now!!'],
    ],
  },
  'bokuima': {
    guide: 'https://seesaawiki.jp/lovelive_call/d/%cb%cd%a4%e9%a4%cf%ba%a3%a4%ce%a4%ca%a4%ab%a4%c7',
    calls: [
      ['ぶつかり合うこころ', 'こころ (kokoro)'],
      ['試されるだろう', 'わかってる (wakatteru)'],
      ['We\'ll be star!', 'We\'ll be star!'],
      ['新しい場所が', '場所が (basho ga)'],
      ['ときめきを抱いて', '抱いて (daite)'],
      ['予想できないちから', 'ちから (chikara)'],
      ['We can fly!', 'We can fly!'],
      ['広がるよ君と', '君と (kimi to)'],
      ['刺激への期待', '期待 (kitai)'],
      ['大きくなるほど', '試されるだろう (tamesareru darou)'],
      ['僕の温度は / 熱すぎて', '僕の温度は / 熱すぎて'],
    ],
  },
  'sds': {
    guide: 'https://lovelivecall.hatenablog.com/entry/sunny_day_song',
    calls: [
      ['乗り越えられる', 'Two claps (PanPan)'],
      ['Sun power! / Song power!', 'Two claps (PanPan)'],
      ['Song power!, last time', '歌うよ (utau yo)'],
      ['Sun power!, last time', 'こんな夢 (konna yume)'],
    ],
  },
};

/** What to do with the penlight in this song, when it isn't the singers' own colours. */
export const LIGHT: Record<string, string> = {
  'snow-halation': 'White until the quiet last chorus, then orange.',
  'miraboku': 'One guide turns orange at 未来をどうしようかな！？, the quiet part near the end.',
};

/** Each singer's official penlight colour, by member id. */
export const LIGHT_NAMES: Record<string, Record<number, string>> = {
  muse: { 1: 'orange', 3: 'white', 5: 'yellow', 6: 'red' },
  aqours: { 1: 'orange', 2: 'light blue', 3: 'sakura pink', 4: 'yellow', 6: 'white' },
  nijigasaki: { 1: 'light pink', 2: 'pastel yellow', 4: 'royal blue', 5: 'super orange', 6: 'violet', 7: 'scarlet', 8: 'light green', 9: 'paper white', 10: 'jade green', 11: 'platinum silver', 12: 'pink gold' },
  liella: { 1: 'marigold', 2: 'pastel blue', 3: 'peach pink', 4: 'melon green', 5: 'sapphire blue', 6: 'maize yellow', 7: 'rouge red', 8: 'ice green white', 9: 'pink', 10: 'elegant purple', 11: 'smoky blue' },
};
