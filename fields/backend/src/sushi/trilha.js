// A trilha do Sushi-sensei: o que cada lição diária ensina, em ordem. Puro, sem banco e sem modelo.
//
// A parte dos kana segue a ESTRUTURA dos livros "Learn Hiragana" e "Learn Katakana" do Tofugu: as
// colunas na ordem deles (vogais, K, S, T, N, H, M, Y, R, W + ん), uma dica visual por caractere, o
// aviso das exceções (shi, chi, tsu, fu, wo) e dos kana parecidos, palavras de verdade para ler ao fim
// de cada coluna (só com kana já vistos) e, depois do básico, dakuten/handakuten, combinações, o っ
// pequeno e, no katakana, a vogal longa (ー) e os sons de palavra estrangeira. As dicas daqui foram
// reescritas para quem fala português: as do livro se apoiam em palavras do inglês.
//
// `passo` é quantas lições o aluno já recebeu: 0 = boas-vindas, depois hiragana, katakana e, daí em
// diante, kanji. Todo dia tem também o kanji do dia (KANJI[passo]), desde o primeiro.

const k = (kana, romaji, dica, nota = null) => Object.freeze({ kana, romaji, dica, ...(nota && { nota }) });
const p = (japones, romaji, significado) => Object.freeze({ japones, romaji, significado });

const HIRAGANA = [
  {
    titulo: "as cinco vogais",
    explicacao: "Tudo no hiragana sai destas cinco vogais. O som é quase o do português: a, i, u, e (fechado, como em \"você\"), o (fechado, como em \"avô\").",
    kana: [
      k("あ", "a", "Tem um A escondido no meio do desenho. O parecido お não tem."),
      k("い", "i", "Duas enguias em pé, lado a lado, imitando a letra i."),
      k("う", "u", "Um U deitado de lado, usando um chapeuzinho."),
      k("え", "e", "Uma ema de crista correndo: e de ema."),
      k("お", "o", "Tem dois \"o\": a volta de baixo e o tracinho solto à direita. É o que o separa de あ."),
    ],
    palavras: [p("あお", "ao", "azul"), p("いえ", "ie", "casa"), p("うえ", "ue", "em cima")],
  },
  {
    titulo: "a coluna do K",
    explicacao: "Daqui em diante é sempre consoante + vogal: K + a, i, u, e, o.",
    kana: [
      k("か", "ka", "Um mosquito de asa levantada. E mosquito em japonês é justamente か (ka)."),
      k("き", "ki", "Uma chave antiga: em inglês, key, que se lê \"ki\"."),
      k("く", "ku", "O bico aberto de um cuco: \"ku-ku!\""),
      k("け", "ke", "Um poste e uma alga comprida balançando ao lado: kelp, ke."),
      k("こ", "ko", "Duas minhocas dividindo o mesmo canto: elas co-habitam."),
    ],
    palavras: [p("き", "ki", "árvore"), p("こえ", "koe", "voz"), p("くうき", "kuuki", "ar")],
  },
  {
    titulo: "a coluna do S",
    explicacao: "Aqui aparece a primeira exceção: não existe \"si\", o som é shi (como \"xi\").",
    kana: [
      k("さ", "sa", "Duas mãos mexendo uma tigela de salada. Parece き com um traço a menos."),
      k("し", "shi", "Um anzol: \"xi, fisguei!\"", "Exceção: é shi, não si."),
      k("す", "su", "Uma montanha-russa com looping: você grita \"suuu-bindo!\""),
      k("せ", "se", "Uma boca aberta com um canino de vampiro. Ele está com sede: se."),
      k("そ", "so", "Um canudo em zigue-zague: alguém tomando soda."),
    ],
    palavras: [p("しお", "shio", "sal"), p("すし", "sushi", "sushi"), p("せかい", "sekai", "mundo")],
  },
  {
    titulo: "a coluna do T",
    explicacao: "Mais duas exceções: no lugar de \"ti\" e \"tu\", o japonês tem chi (\"tchi\") e tsu.",
    kana: [
      k("た", "ta", "Dá para ler um \"t\" e um \"a\" juntinhos: ta."),
      k("ち", "chi", "Um rosto de perfil no sorriso forçado da foto: \"xiiis!\"", "Exceção: é chi (tchi), não ti."),
      k("つ", "tsu", "Uma onda grande quebrando: tsunami.", "Exceção: é tsu, não tu."),
      k("て", "te", "Um telescópio de mão. E mão em japonês é て (te)."),
      k("と", "to", "Um dedão do pé com um espinho fincado: \"tô ferrado!\""),
    ],
    palavras: [p("て", "te", "mão"), p("つき", "tsuki", "lua"), p("ちかてつ", "chikatetsu", "metrô")],
  },
  {
    titulo: "a coluna do N",
    explicacao: "Cuidado com ぬ e ね: são parecidos entre si e com outros que ainda vêm (め, れ, わ). Repare sempre no final do traço.",
    kana: [
      k("な", "na", "Uma cruz no alto e alguém ajoelhado rezando: na igreja."),
      k("に", "ni", "Uma agulha à esquerda e duas linhas: em inglês needle, \"ni\"."),
      k("ぬ", "nu", "Macarrão todo enrolado, sem nenhuma quina e com uma voltinha no fim: noodles, nu."),
      k("ね", "ne", "Um gato com o rabo enrolado no fim. Gato em japonês é ねこ (neko)."),
      k("の", "no", "A placa de proibido, um círculo com a barra: \"no!\""),
    ],
    palavras: [p("ねこ", "neko", "gato"), p("いぬ", "inu", "cachorro"), p("なつ", "natsu", "verão")],
  },
  {
    titulo: "a coluna do H",
    explicacao: "O H é aspirado, como o \"r\" de \"rato\" no sotaque carioca. Exceção: não existe \"hu\", é fu, soprado entre os lábios, sem encostar os dentes.",
    kana: [
      k("は", "ha", "Um H com uma voltinha embaixo: dá para ler \"Ha\"."),
      k("ひ", "hi", "Uma boca bem aberta rindo: \"hi hi hi!\""),
      k("ふ", "fu", "O Monte Fuji visto de longe, com fumaça em volta.", "Exceção: é fu, não hu."),
      k("へ", "he", "Um morrinho baixo. Subir cansa: \"hé... hé...\""),
      k("ほ", "ho", "Uma chaminé à esquerda e o Papai Noel: \"ho ho ho!\". É o は com um traço a mais em cima."),
    ],
    palavras: [p("はい", "hai", "sim"), p("ひと", "hito", "pessoa"), p("ふく", "fuku", "roupa")],
  },
  {
    titulo: "a coluna do M",
    explicacao: "Sem exceções aqui. Só não confunda め com ぬ: め não tem a voltinha no fim.",
    kana: [
      k("ま", "ma", "O mastro de um navio com duas vergas: ma de mastro."),
      k("み", "mi", "Parece um 21 escrito com pressa. Cante a nota: \"mi mi miii\"."),
      k("む", "mu", "Uma vaca de perfil fazendo \"muuu\"."),
      k("め", "me", "Um olho maquiado. Olho em japonês é め (me)."),
      k("も", "mo", "Um anzol com mais iscas, para pescar um monte de peixe: mo."),
    ],
    palavras: [p("みみ", "mimi", "orelha"), p("もも", "momo", "pêssego"), p("むし", "mushi", "inseto")],
  },
  {
    titulo: "a coluna do Y",
    explicacao: "Só três: ya, yu, yo. \"Yi\" e \"ye\" não existem mais. O Y soa como o \"i\" de \"iate\".",
    kana: [
      k("や", "ya", "Um iate com a âncora descendo: ia-te, ya."),
      k("ゆ", "yu", "Um peixe de olho grande encarando você: em inglês you, \"yu\"."),
      k("よ", "yo", "Um ioiô pendurado no dedo: yo-yo."),
    ],
    palavras: [p("ゆき", "yuki", "neve"), p("やま", "yama", "montanha"), p("よむ", "yomu", "ler")],
  },
  {
    titulo: "a coluna do R",
    explicacao: "Boa notícia para quem fala português: o R japonês é o nosso \"r\" fraco de \"caro\" e \"arara\", um toque rápido da língua. Nunca o de \"rato\".",
    kana: [
      k("ら", "ra", "Uma rã sentada, pronta para pular: ra."),
      k("り", "ri", "Dois juncos balançando na beira do rio: ri."),
      k("る", "ru", "Uma rua que termina numa rotatória: a voltinha no fim é o que a separa de ろ."),
      k("れ", "re", "Alguém ajoelhado em reverência, com o joelho apontando para fora: re."),
      k("ろ", "ro", "A mesma estrada de る, sem a voltinha: uma rodovia simples."),
    ],
    palavras: [p("さくら", "sakura", "flor de cerejeira"), p("くるま", "kuruma", "carro"), p("れきし", "rekishi", "história")],
  },
  {
    titulo: "a coluna do W e o ん",
    explicacao: "A coluna estranha. わ é normal. を se lê \"o\" e só aparece como partícula, marcando o objeto da frase. ん é a única consoante sozinha, o \"n\" do fim de \"bom\" sem fechar a boca. Com eles, você fecha os 46 hiragana básicos!",
    kana: [
      k("わ", "wa", "Igual ao ね, o gato, mas sem o rabo enrolado: sobrou um arco aberto. \"Uau\": wa."),
      k("を", "wo", "Alguém pegando um bumerangue com a boca: \"uou!\"", "Lê-se \"o\". Só é usado como partícula."),
      k("ん", "n", "Quase um \"n\" minúsculo cursivo, com o mesmo som."),
    ],
    palavras: [p("わらう", "warau", "rir"), p("にほん", "nihon", "Japão"), p("ほんをよむ", "hon o yomu", "ler um livro")],
  },
  {
    titulo: "dakuten: K vira G, S vira Z",
    explicacao: "Sem caractere novo: dois risquinhos (゛, o dakuten) no canto mudam o som de quem você já conhece. K vira G (sempre o G de \"gato\": ぎ é \"gui\", げ é \"gue\"). S vira Z, e o し (shi) vira じ (ji, \"dji\").",
    kana: [k("が", "ga"), k("ぎ", "gi"), k("ぐ", "gu"), k("げ", "ge"), k("ご", "go"), k("ざ", "za"), k("じ", "ji"), k("ず", "zu"), k("ぜ", "ze"), k("ぞ", "zo")],
    resumo: p("か → が", "ka → ga", "o dakuten (゛) deixa o som sonoro"),
    palavras: [p("かぎ", "kagi", "chave"), p("かぞく", "kazoku", "família"), p("にほんご", "nihongo", "língua japonesa")],
  },
  {
    titulo: "dakuten: T vira D, H vira B, e o P",
    explicacao: "T vira D (ぢ e づ soam \"ji\" e \"zu\" e são raros). H vira B. E a bolinha (゜, o handakuten) só entra na coluna do H, que vira P.",
    kana: [
      k("だ", "da"), k("ぢ", "ji"), k("づ", "zu"), k("で", "de"), k("ど", "do"), k("ば", "ba"), k("び", "bi"), k("ぶ", "bu"), k("べ", "be"), k("ぼ", "bo"),
      k("ぱ", "pa"), k("ぴ", "pi"), k("ぷ", "pu"), k("ぺ", "pe"), k("ぽ", "po"),
    ],
    resumo: p("は → ば → ぱ", "ha → ba → pa", "dois risquinhos dão B, a bolinha dá P"),
    palavras: [p("ともだち", "tomodachi", "amigo"), p("たべる", "taberu", "comer"), p("えんぴつ", "enpitsu", "lápis")],
  },
  {
    titulo: "as combinações com ゃ ゅ ょ",
    explicacao: "Um kana terminado em \"i\" (き, し, ち, に, ひ, み, り, ぎ, じ, び, ぴ) mais um や, ゆ ou よ PEQUENO vira um som só, e o \"i\" some: き + ゃ = きゃ (kya). Repare no tamanho: きや é \"kiya\", きゃ é \"kya\".",
    kana: [k("きゃ", "kya"), k("きゅ", "kyu"), k("きょ", "kyo"), k("しゃ", "sha"), k("しゅ", "shu"), k("しょ", "sho"), k("ちゃ", "cha"), k("ちゅ", "chu"), k("ちょ", "cho"), k("じゃ", "ja"), k("りょ", "ryo")],
    resumo: p("き + ゃ = きゃ", "ki + ya = kya", "o や, ゆ, よ pequeno funde os dois sons"),
    palavras: [p("おちゃ", "ocha", "chá"), p("きょう", "kyou", "hoje"), p("しゃしん", "shashin", "foto")],
  },
  {
    titulo: "o っ pequeno",
    explicacao: "O つ pequeno (っ) não tem som: é uma pausa curtinha antes da consoante seguinte, que no romaji aparece dobrada. きて (kite) é \"venha\"; きって (kitte) é \"selo\". Com isso você lê qualquer coisa em hiragana. Amanhã começa o katakana!",
    kana: [k("っ", "(pausa)")],
    resumo: p("きって", "kitte", "selo: o っ dobra a consoante seguinte"),
    palavras: [p("きって", "kitte", "selo"), p("がっこう", "gakkou", "escola"), p("ちょっと", "chotto", "um pouco")],
  },
];

const KATAKANA = [
  {
    titulo: "as cinco vogais",
    explicacao: "O katakana tem exatamente os mesmos sons do hiragana, com traços retos. Serve para palavras estrangeiras, nomes de fora e para dar ênfase. O traço ー alonga a vogal anterior: você já vai vê-lo nas palavras.",
    kana: [
      k("ア", "a", "Um A maiúsculo torto, que perdeu uma perna."),
      k("イ", "i", "Um \"i\" de pé encostado numa parede inclinada."),
      k("ウ", "u", "O mesmo desenho do hiragana う, só que com quinas."),
      k("エ", "e", "Um elevador de portas fechadas, visto de frente: e."),
      k("オ", "o", "Um cantor de ópera de braços abertos: \"ôôô!\""),
    ],
    palavras: [p("アイ", "ai", "olho (eye, em inglês)"), p("エア", "ea", "ar (air)")],
  },
  {
    titulo: "a coluna do K",
    explicacao: "Vários katakana são o hiragana simplificado: compare カ com か e キ com き.",
    kana: [
      k("カ", "ka", "O hiragana か sem o tracinho solto."),
      k("キ", "ki", "O hiragana き sem a parte de baixo: a chave (key) de novo."),
      k("ク", "ku", "O bico de um cuco, agora anguloso: \"ku-ku!\""),
      k("ケ", "ke", "A letra K com os traços meio soltos."),
      k("コ", "ko", "Um colchete, ou um canto de parede: ko."),
    ],
    palavras: [p("ケーキ", "keeki", "bolo (cake)"), p("ココア", "kokoa", "chocolate quente (cocoa)")],
  },
  {
    titulo: "a coluna do S",
    explicacao: "Atenção ao シ (shi): guarde bem a cara dele, porque amanhã chega o ツ (tsu), o seu sósia.",
    kana: [
      k("サ", "sa", "Um espeto atravessando duas sardinhas: sa."),
      k("シ", "shi", "Um rosto sorrindo de lado: dois olhos e a boca subindo. Os traços são mais deitados.", "Exceção: é shi, não si."),
      k("ス", "su", "Um cabide para pendurar o suéter: su."),
      k("セ", "se", "O hiragana せ com quinas."),
      k("ソ", "so", "Uma agulha e uma linha, os traços bem em pé. Costurar em inglês é sew, \"so\"."),
    ],
    palavras: [p("スキー", "sukii", "esqui (ski)"), p("ソース", "soosu", "molho (sauce)"), p("コース", "koosu", "curso, percurso (course)")],
  },
  {
    titulo: "a coluna do T",
    explicacao: "O truque do Tofugu para シ e ツ: traços deitados formam um rosto (シ, shi); traços em pé são agulhas (ツ, tsu, como o ソ, que tem uma agulha só).",
    kana: [
      k("タ", "ta", "Um ク com um traço dentro: uma pipa, que em japonês é たこ (tako)."),
      k("チ", "chi", "Uma líder de torcida de braços abertos: cheerleader, \"tchi\".", "Exceção: é chi, não ti."),
      k("ツ", "tsu", "Duas agulhas e uma linha, traços em pé. Compare com シ (shi), de traços deitados.", "Exceção: é tsu, não tu."),
      k("テ", "te", "Um poste de telefone: te."),
      k("ト", "to", "Um totem com um galho de lado: to."),
    ],
    palavras: [p("テスト", "tesuto", "prova (test)"), p("タクシー", "takushii", "táxi"), p("スカート", "sukaato", "saia (skirt)")],
  },
  {
    titulo: "a coluna do N",
    explicacao: "ノ é um traço só. Não confunda com ソ e ン, que têm um risquinho a mais.",
    kana: [
      k("ナ", "na", "Uma cruz torta, como a do hiragana な: na igreja de novo."),
      k("ニ", "ni", "Duas linhas. E dois em japonês é に (ni), escrito 二."),
      k("ヌ", "nu", "Macarrão preso entre os hashis: noodles, nu."),
      k("ネ", "ne", "Um nenê de braços abertos pedindo colo: ne."),
      k("ノ", "no", "Só a barra da placa de proibido: \"no!\""),
    ],
    palavras: [p("テニス", "tenisu", "tênis (o esporte)"), p("ノート", "nooto", "caderno (note)"), p("カヌー", "kanuu", "canoa")],
  },
  {
    titulo: "a coluna do H",
    explicacao: "ヘ é idêntico ao hiragana へ: um presente. E フ, como ふ, é fu.",
    kana: [
      k("ハ", "ha", "Dois traços formando um telhado aberto: habitação, ha."),
      k("ヒ", "hi", "Uma boca de perfil rindo: \"hi hi\"."),
      k("フ", "fu", "Uma bandeira ao vento, que sopra \"fuuu\".", "Exceção: é fu, não hu."),
      k("ヘ", "he", "Igualzinho ao hiragana へ."),
      k("ホ", "ho", "Uma árvore de Natal estilizada: \"ho ho ho!\""),
    ],
    palavras: [p("コーヒー", "koohii", "café (coffee)"), p("ハート", "haato", "coração (heart)"), p("ナイフ", "naifu", "faca (knife)")],
  },
  {
    titulo: "a coluna do M",
    explicacao: "マ e ム são fáceis de trocar: マ tem a ponta para baixo, ム tem a base embaixo.",
    kana: [
      k("マ", "ma", "Um marcador de mapa, com a ponta para baixo: ma."),
      k("ミ", "mi", "Três riscos, como três minhocas. E minhoca em japonês é ミミズ (mimizu)."),
      k("ム", "mu", "A cara de uma vaca vista de frente, com o focinho: \"muuu\"."),
      k("メ", "me", "Um X: \"me marca aqui\"."),
      k("モ", "mo", "O hiragana も sem o gancho."),
    ],
    palavras: [p("メモ", "memo", "anotação (memo)"), p("トマト", "tomato", "tomate"), p("ハム", "hamu", "presunto (ham)")],
  },
  {
    titulo: "a coluna do Y",
    explicacao: "De novo só três. ユ e コ se parecem: ユ tem a base mais comprida.",
    kana: [
      k("ヤ", "ya", "O hiragana や com menos curva."),
      k("ユ", "yu", "Um U deitado de lado em cima de um chão: yu."),
      k("ヨ", "yo", "Um E olhando para trás: \"yo!\""),
    ],
    palavras: [p("タイヤ", "taiya", "pneu (tire)"), p("ユーモア", "yuumoa", "humor"), p("ヨーヨー", "yooyoo", "ioiô")],
  },
  {
    titulo: "a coluna do R",
    explicacao: "Como o japonês não separa R de L, as duas letras das palavras estrangeiras caem aqui: \"hotel\" vira ホテル (hoteru).",
    kana: [
      k("ラ", "ra", "Um rapaz de boné visto de perfil: ra."),
      k("リ", "ri", "O hiragana り, mais reto."),
      k("ル", "ru", "Uma rua que se divide em duas: ru."),
      k("レ", "re", "Parece um L. No japonês R e L são o mesmo som: re."),
      k("ロ", "ro", "Um quadrado, como uma roda que não rola: ro."),
    ],
    palavras: [p("カメラ", "kamera", "câmera"), p("ミルク", "miruku", "leite (milk)"), p("アイスクリーム", "aisukuriimu", "sorvete (ice cream)")],
  },
  {
    titulo: "a coluna do W e o ン",
    explicacao: "O grande perigo do katakana: ン (n) e ソ (so) são sósias, como シ e ツ. No ン o risco pequeno é mais deitado, e o traço longo sobe da esquerda. ヲ quase não se usa. Com isso, os 46 katakana básicos estão completos!",
    kana: [
      k("ワ", "wa", "Um ウ que perdeu o chapéu: \"uá!\""),
      k("ヲ", "wo", "Um フ com um traço a mais.", "Lê-se \"o\". É raríssimo."),
      k("ン", "n", "Um olho e uma boca subindo, traços deitados, como no シ. Compare com ソ (so)."),
    ],
    palavras: [p("ワイン", "wain", "vinho (wine)"), p("レストラン", "resutoran", "restaurante"), p("ラーメン", "raamen", "lámen")],
  },
  {
    titulo: "dakuten, handakuten e o ヴ",
    explicacao: "Os risquinhos e a bolinha funcionam igual ao hiragana: K vira G, S vira Z, T vira D, H vira B ou P. A novidade é o ヴ (vu), um ウ com dakuten, criado para o som de V das palavras estrangeiras. Na prática quase todo mundo pronuncia \"bu\".",
    kana: [k("ガ", "ga"), k("ジ", "ji"), k("ズ", "zu"), k("ダ", "da"), k("デ", "de"), k("ド", "do"), k("バ", "ba"), k("ビ", "bi"), k("ブ", "bu"), k("パ", "pa"), k("ピ", "pi"), k("プ", "pu"), k("ペ", "pe"), k("ポ", "po"), k("ヴ", "vu")],
    resumo: p("ハ → バ → パ", "ha → ba → pa", "a mesma regra do hiragana"),
    palavras: [p("パン", "pan", "pão"), p("ビール", "biiru", "cerveja (beer)"), p("テレビ", "terebi", "televisão"), p("ブラジル", "burajiru", "Brasil")],
  },
  {
    titulo: "combinações e os sons estrangeiros",
    explicacao: "As combinações com ャ ュ ョ funcionam como no hiragana. E o katakana vai além, com vogais pequenas (ァ ィ ェ ォ) para sons que o japonês não tinha: ファ (fa), フィ (fi), フェ (fe), フォ (fo), ティ (ti), ディ (di), ウィ (wi), ウェ (we), シェ (she), ジェ (je), チェ (che). Por ora basta reconhecer: com o uso eles ficam naturais.",
    kana: [k("シャ", "sha"), k("チョ", "cho"), k("ジュ", "ju"), k("ファ", "fa"), k("フィ", "fi"), k("フェ", "fe"), k("フォ", "fo"), k("ティ", "ti"), k("ディ", "di"), k("ウィ", "wi"), k("ウェ", "we"), k("シェ", "she"), k("ジェ", "je"), k("チェ", "che")],
    resumo: p("フ + ァ = ファ", "fu + a = fa", "vogal pequena cria sons estrangeiros"),
    palavras: [p("パーティー", "paatii", "festa (party)"), p("カフェ", "kafe", "café (o lugar)"), p("チョコレート", "chokoreeto", "chocolate"), p("ジュース", "juusu", "suco (juice)")],
  },
  {
    titulo: "a vogal longa (ー) e o ッ",
    explicacao: "O hiragana alonga a vogal repetindo-a; o katakana usa o traço ー, que estica a vogal anterior. Faz diferença: チーズ (chiizu) é \"queijo\", チズ (chizu) é \"mapa\". E o ッ pequeno dobra a consoante seguinte, como o っ. Com esta lição você lê hiragana e katakana inteiros. Daqui para a frente, o foco é kanji!",
    kana: [k("ー", "(alonga a vogal)"), k("ッ", "(pausa)")],
    resumo: p("チーズ", "chiizu", "queijo: o ー estica a vogal"),
    palavras: [p("チーズ", "chiizu", "queijo (cheese)"), p("コップ", "koppu", "copo"), p("サッカー", "sakkaa", "futebol (soccer)")],
  },
];

/** Os kanji do dia, em ordem: os do nível mais básico (N5), dos números e da natureza para a escola e o tempo. */
export const KANJI = Object.freeze([..."日一二三四五六七八九十人月火水木金土山川田口目耳手足力大小中上下左右子女男学校先生年時分今何名本友見行来食飲話聞読書買出入休立車電気天雨花白円百千万国語東西南北外間長高安新古半午前後毎週道駅店"]);

export const FASES = Object.freeze(["INTRO", "HIRAGANA", "KATAKANA", "KANJI"]);

/** O que as boas-vindas ensinam: um de cada alfabeto. */
export const INTRO = Object.freeze({
  hiragana: k("あ", "a", "Tem um A escondido no meio do desenho."),
  katakana: k("ア", "a", "Um A maiúsculo torto, que perdeu uma perna."),
  kanji: "日",
});

const congelar = (fase, etapas) => etapas.map((e, i) => Object.freeze({
  fase, numero: i + 1, de: etapas.length, ...e, kana: Object.freeze(e.kana), palavras: Object.freeze(e.palavras),
}));
export const ETAPAS_HIRAGANA = Object.freeze(congelar("HIRAGANA", HIRAGANA));
export const ETAPAS_KATAKANA = Object.freeze(congelar("KATAKANA", KATAKANA));
/** Quantas lições até o fim dos kana (boas-vindas + hiragana + katakana). */
export const LICOES_DE_KANA = 1 + ETAPAS_HIRAGANA.length + ETAPAS_KATAKANA.length;

/**
 * A lição do `passo` (0, 1, 2…): {fase, kanji, ...}. `kanji` é o do dia, ou null quando a lista acabou
 * (aí quem escolhe é o modelo, fora dos já ensinados). Nas fases de kana vem a etapa inteira.
 */
export function etapaDe(passo) {
  if (!Number.isInteger(passo) || passo < 0) throw new TypeError("etapaDe: passo é um inteiro a partir de 0");
  const kanji = KANJI[passo] ?? null;
  if (passo === 0) return { fase: "INTRO", kanji, intro: INTRO };
  if (passo <= ETAPAS_HIRAGANA.length) return { ...ETAPAS_HIRAGANA[passo - 1], kanji };
  if (passo < LICOES_DE_KANA) return { ...ETAPAS_KATAKANA[passo - 1 - ETAPAS_HIRAGANA.length], kanji };
  return { fase: "KANJI", kanji };
}

/** Os kana que o aluno já viu antes da lição do `passo` (para o modelo escolher palavras que ele leia). */
export function kanaVistos(passo) {
  const etapas = [...ETAPAS_HIRAGANA, ...ETAPAS_KATAKANA].slice(0, Math.max(0, Math.min(passo, LICOES_DE_KANA) - 1));
  return etapas.flatMap((e) => e.kana.map((c) => c.kana));
}

/** Onde o aluno está, em palavras, para o contexto do modelo e para a ferramenta de progresso. */
export function resumoDoProgresso(passo) {
  const feitas = Math.max(0, passo);
  const proxima = etapaDe(feitas);
  const rotulo = { INTRO: "boas-vindas", HIRAGANA: "hiragana", KATAKANA: "katakana", KANJI: "kanji" }[proxima.fase];
  return {
    licoes_recebidas: feitas,
    fase_da_proxima_licao: rotulo,
    proxima_licao: proxima.titulo ? `${rotulo}: ${proxima.titulo} (${proxima.numero} de ${proxima.de})` : rotulo,
    hiragana: feitas > ETAPAS_HIRAGANA.length ? "completo" : `${Math.max(0, feitas - 1)} de ${ETAPAS_HIRAGANA.length} lições`,
    katakana: feitas >= LICOES_DE_KANA ? "completo" : `${Math.max(0, feitas - 1 - ETAPAS_HIRAGANA.length)} de ${ETAPAS_KATAKANA.length} lições`,
    kanji_ja_vistos: KANJI.slice(0, feitas).join(""),
  };
}
