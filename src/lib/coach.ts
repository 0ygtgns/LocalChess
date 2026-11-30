import { Chess, type Square } from "chess.js";
import { parseUciMove, pvUciToSan } from "./chessUtils";
import { PIECE_NAMES, type Language } from "./i18n";
import type { MoveAnalysisRecord, Score } from "../types/chess";

export interface CoachLessonExplanation {
  moveLabel: string;
  whatHappened: string;
  whyMistake: string;
  betterMoveSummary: string;
  refutationSan: string | null;
  bestMoveSan: string | null;
  isMistakeOrWorse: boolean;
}

type MistakeReason =
  | "good_exact"
  | "good_solid"
  | "walked_into_mate"
  | "missed_mate"
  | "hung_piece"
  | "missed_capture"
  | "allowed_check"
  | "lost_advantage"
  | "passive_equal"
  | "imprecise";

type BestMoveReason =
  | "already_best"
  | "castle"
  | "capture"
  | "check"
  | "promotion"
  | "positional";

interface MoveDetail {
  san: string;
  pieceName: string;
  capturedName: string | null;
  givesCheck: boolean;
  isCastle: boolean;
  isPromotion: boolean;
  toSquare: string;
}

function evalToPawns(score: Score, moverIsWhite: boolean): number {
  const signed =
    score.type === "mate"
      ? score.value > 0
        ? 12
        : -12
      : score.value / 100;
  return moverIsWhite ? signed : -signed;
}

function describeMove(fen: string, uci: string, lang: Language): MoveDetail | null {
  try {
    const chess = new Chess(fen);
    const parsed = parseUciMove(uci);
    if (!parsed) return null;
    const applied = chess.move({
      from: parsed.from as Square,
      to: parsed.to as Square,
      promotion: parsed.promotion,
    });
    if (!applied) return null;
    return {
      san: applied.san,
      pieceName: PIECE_NAMES[lang][applied.piece] ?? applied.piece,
      capturedName: applied.captured
        ? PIECE_NAMES[lang][applied.captured] ?? applied.captured
        : null,
      givesCheck: chess.inCheck(),
      isCastle: applied.san === "O-O" || applied.san === "O-O-O",
      isPromotion: Boolean(applied.promotion),
      toSquare: applied.to,
    };
  } catch {
    return null;
  }
}

interface CoachPhrases {
  whatGood: (num: number, san: string) => string;
  whatMistake: (num: number, san: string, major: boolean) => string;
  why: Record<
    MistakeReason,
    (ctx: {
      san: string;
      refSan: string;
      refCap: string;
      bestSan: string;
      bestCap: string;
    }) => string
  >;
  better: Record<
    BestMoveReason,
    (ctx: { bestSan: string; bestPiece: string; bestCap: string; toSq: string }) => string
  >;
}

const COACH_PHRASES: Record<Language, CoachPhrases> = {
  tr: {
    whatGood: (n, san) => `${n}. hamlede ${san} oynadın — oldukça sağlam ve dengeli bir seçim.`,
    whatMistake: (n, san, major) =>
      major
        ? `${n}. hamlede oynadığın ${san} oyunun dengesini rakibinin lehine çevirdi.`
        : `${n}. hamlede oynadığın ${san} rakibine gereksiz bir rahatlık verdi.`,
    why: {
      good_exact: () =>
        "Taşların uyum içinde kaldı ve rakibine hiçbir açık vermedin.",
      good_solid: () =>
        "Konumunu güvenle korudun; bu hamle planına gayet iyi uyuyor.",
      walked_into_mate: ({ refSan }) =>
        `Şahının önü savunmasız kaldı ve rakibin${
          refSan ? ` ${refSan} ile başlayan` : ""
        } doğrudan bir mat saldırısı yakaladı.`,
      missed_mate: ({ bestSan }) =>
        `Bu konumda oyunu doğrudan bitirecek bir şah mat fırsatı vardı. ${bestSan} yerine başka bir hamle yapınca rakibin nefes aldı.`,
      hung_piece: ({ refSan, refCap }) =>
        `Taş güvenliğini gözden kaçırdın: rakibin hemen ${refSan} oynayarak ${refCap} taşını alabiliyor.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `Güzel bir fırsatı kaçırdın — ${bestSan} ile rakibin ${bestCap} taşını kazanabilirdin.`,
      allowed_check: ({ refSan }) =>
        `Rakibin hemen ${refSan} ile şah çekip oyunun kontrolünü eline alabiliyor.`,
      lost_advantage: () =>
        "Üstün durumdaydın ama bu hamle fazla pasif kaldı ve rakibinin oyuna geri dönmesine izin verdi.",
      passive_equal: () =>
        "Dengeli bir konumda oynanan bu hamle taşlarının düzenini bozdu ve inisiyatifi rakibe bıraktı.",
      imprecise: ({ refSan }) =>
        `Bu hamle biraz yavaş kaldı${
          refSan ? ` ve rakibine ${refSan} ile daha aktif bir oyun kurma şansı verdi` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) =>
        `Zaten en doğru hamle olan ${bestSan} hamlesini buldun.`,
      castle: ({ bestSan }) =>
        `Bunun yerine ${bestSan} ile rok atarak şahını güvene alıp kaleni oyuna katmalıydın.`,
      capture: ({ bestSan, bestCap }) =>
        `Bunun yerine ${bestSan} oynayıp rakibin ${bestCap} taşını kazanmak çok daha güçlüydü.`,
      check: ({ bestSan }) =>
        `Bunun yerine ${bestSan} ile şah çekip rakibini savunmaya zorlamalıydın.`,
      promotion: ({ bestSan }) =>
        `Bunun yerine ${bestSan} ile piyonunu terfi ettirip oyunu büyük ölçüde çözmeliydin.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Bunun yerine ${bestSan} oynayarak ${bestPiece} taşını ${toSq} karesine getirmek taşlarını çok daha etkili hale getirirdi.`,
    },
  },
  en: {
    whatGood: (n, san) => `On move ${n}, ${san} was a calm and solid choice.`,
    whatMistake: (n, san, major) =>
      major
        ? `On move ${n}, ${san} swung the game in your opponent's favor.`
        : `On move ${n}, ${san} gave your opponent an unnecessary opening.`,
    why: {
      good_exact: () =>
        "Your pieces stay coordinated and you gave your opponent no targets.",
      good_solid: () =>
        "A sensible move that keeps your position safe and well balanced.",
      walked_into_mate: ({ refSan }) =>
        `Your king became exposed, allowing a direct mating attack${
          refSan ? ` starting with ${refSan}` : ""
        }.`,
      missed_mate: ({ bestSan }) =>
        `You had a winning checkmate on the board with ${bestSan}, and this move lets your opponent escape.`,
      hung_piece: ({ refSan, refCap }) =>
        `A piece was left unprotected: your opponent can immediately play ${refSan} and win your ${refCap}.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `You missed a clean tactic — ${bestSan} won your opponent's ${bestCap}.`,
      allowed_check: ({ refSan }) =>
        `Your opponent can immediately seize the initiative with the check ${refSan}.`,
      lost_advantage: () =>
        "You held a clear upper hand, but this move was too passive and let your opponent back in.",
      passive_equal: () =>
        "In a balanced position, this move weakens your coordination and hands the initiative over.",
      imprecise: ({ refSan }) =>
        `This was slightly slow${
          refSan ? `, letting your opponent get active with ${refSan}` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) =>
        `You already found the best move on the board: ${bestSan}.`,
      castle: ({ bestSan }) =>
        `Play ${bestSan} instead to tuck your king into safety and activate your rook.`,
      capture: ({ bestSan, bestCap }) =>
        `Play ${bestSan} instead to win your opponent's ${bestCap}.`,
      check: ({ bestSan }) =>
        `Play ${bestSan} instead to give check and keep your opponent on the defensive.`,
      promotion: ({ bestSan }) =>
        `Play ${bestSan} instead to promote your pawn right away.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Play ${bestSan} instead — placing your ${bestPiece} on ${toSq} controls the board much better.`,
    },
  },
  fr: {
    whatGood: (n, san) => `Au coup ${n}, ${san} est un choix solide et bien pensé.`,
    whatMistake: (n, san, major) =>
      major
        ? `Au coup ${n}, ${san} fait basculer la partie en faveur de l'adversaire.`
        : `Au coup ${n}, ${san} laisse un peu trop de liberté à l'adversaire.`,
    why: {
      good_exact: () => "Vos pièces restent bien coordonnées et votre position est sûre.",
      good_solid: () => "Un coup sérieux qui maintient un bon équilibre.",
      walked_into_mate: ({ refSan }) =>
        `Votre roi devient très vulnérable face à une attaque de mat${
          refSan ? ` dès ${refSan}` : ""
        }.`,
      missed_mate: ({ bestSan }) =>
        `Vous aviez un mat décisif avec ${bestSan}, mais ce coup laisse l'adversaire s'en sortir.`,
      hung_piece: ({ refSan, refCap }) =>
        `Attention à la sécurité de vos pièces : l'adversaire peut répondre par ${refSan} et gagner votre ${refCap}.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `Vous avez manqué une belle occasion : ${bestSan} permettait de prendre le/la ${bestCap} adverse.`,
      allowed_check: ({ refSan }) =>
        `L'adversaire peut immédiatement donner échec avec ${refSan} et prendre l'initiative.`,
      lost_advantage: () =>
        "Vous aviez un net avantage, mais ce coup trop passif permet à l'adversaire de revenir.",
      passive_equal: () =>
        "Dans une position équilibrée, ce coup fragilise vos pièces et cède l'initiative.",
      imprecise: ({ refSan }) =>
        `Ce coup est un peu lent${
          refSan ? ` et laisse l'adversaire s'activer avec ${refSan}` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) => `Vous avez déjà trouvé le meilleur coup : ${bestSan}.`,
      castle: ({ bestSan }) =>
        `Jouez plutôt ${bestSan} pour mettre votre roi à l'abri et activer la tour.`,
      capture: ({ bestSan, bestCap }) =>
        `Jouez plutôt ${bestSan} pour capturer le/la ${bestCap} adverse.`,
      check: ({ bestSan }) =>
        `Jouez plutôt ${bestSan} pour donner échec et garder la pression.`,
      promotion: ({ bestSan }) =>
        `Jouez plutôt ${bestSan} pour promouvoir immédiatement votre pion.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Jouez plutôt ${bestSan} : placer votre ${bestPiece} en ${toSq} améliore nettement votre jeu.`,
    },
  },
  de: {
    whatGood: (n, san) => `Im ${n}. Zug war ${san} eine ruhige und starke Wahl.`,
    whatMistake: (n, san, major) =>
      major
        ? `Im ${n}. Zug drehte ${san} die Partie zugunsten deines Gegners.`
        : `Im ${n}. Zug gab ${san} dem Gegner unnötig viel Spielraum.`,
    why: {
      good_exact: () => "Deine Figuren arbeiten harmonisch zusammen und lassen keine Schwächen zu.",
      good_solid: () => "Ein sicherer Zug, der deine Stellung gut zusammenhält.",
      walked_into_mate: ({ refSan }) =>
        `Dein König steht plötzlich ungeschützt und erlaubt einen direkten Mattangriff${
          refSan ? ` mit ${refSan}` : ""
        }.`,
      missed_mate: ({ bestSan }) =>
        `Mit ${bestSan} hattest du ein klares Matt auf dem Brett — dieser Zug lässt den Gegner entkommen.`,
      hung_piece: ({ refSan, refCap }) =>
        `Eine Figur blieb ungedeckt: dein Gegner kann sofort ${refSan} spielen und deinen ${refCap} gewinnen.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `Hier lag ein Materialgewinn bereit — mit ${bestSan} hättest du den gegnerischen ${bestCap} schlagen können.`,
      allowed_check: ({ refSan }) =>
        `Dein Gegner kann sofort mit ${refSan} Schach geben und die Initiative übernehmen.`,
      lost_advantage: () =>
        "Du standest klar besser, doch dieser Zug war zu passiv und brachte den Gegner zurück ins Spiel.",
      passive_equal: () =>
        "In einer ausgeglichenen Stellung stört dieser Zug dein Zusammenspiel und gibt die Initiative ab.",
      imprecise: ({ refSan }) =>
        `Dieser Zug war etwas zu langsam${
          refSan ? `, sodass der Gegner mit ${refSan} aktiv wird` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) => `Du hast bereits den besten Zug gefunden: ${bestSan}.`,
      castle: ({ bestSan }) =>
        `Spiele stattdessen ${bestSan}, um deinen König in Sicherheit zu bringen.`,
      capture: ({ bestSan, bestCap }) =>
        `Spiele stattdessen ${bestSan}, um den gegnerischen ${bestCap} zu gewinnen.`,
      check: ({ bestSan }) =>
        `Spiele stattdessen ${bestSan}, um Schach zu geben und den Druck hochzuhalten.`,
      promotion: ({ bestSan }) =>
        `Spiele stattdessen ${bestSan}, um den Bauern direkt umzuwandeln.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Spiele stattdessen ${bestSan}: dein ${bestPiece} steht auf ${toSq} deutlich aktiver.`,
    },
  },
  es: {
    whatGood: (n, san) => `En la jugada ${n}, ${san} fue una decisión muy sólida.`,
    whatMistake: (n, san, major) =>
      major
        ? `En la jugada ${n}, ${san} inclinó la partida a favor de tu rival.`
        : `En la jugada ${n}, ${san} le dio demasiada comodidad a tu rival.`,
    why: {
      good_exact: () => "Tus piezas quedan bien coordinadas y sin puntos débiles.",
      good_solid: () => "Una jugada segura que mantiene el equilibrio de la posición.",
      walked_into_mate: ({ refSan }) =>
        `Tu rey quedó expuesto y permite un ataque de mate directo${
          refSan ? ` empezando con ${refSan}` : ""
        }.`,
      missed_mate: ({ bestSan }) =>
        `Tenías jaque mate con ${bestSan}, pero esta jugada deja escapar al rival.`,
      hung_piece: ({ refSan, refCap }) =>
        `Dejaste una pieza sin defensa: tu rival puede responder con ${refSan} y ganar tu ${refCap}.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `Dejaste pasar una buena táctica: con ${bestSan} podías capturar el/la ${bestCap} rival.`,
      allowed_check: ({ refSan }) =>
        `Tu rival puede dar jaque de inmediato con ${refSan} y tomar la iniciativa.`,
      lost_advantage: () =>
        "Tenías una ventaja clara, pero esta jugada fue demasiado pasiva y permitió igualar al rival.",
      passive_equal: () =>
        "En una posición pareja, esta jugada descoordina tus piezas y cede la iniciativa.",
      imprecise: ({ refSan }) =>
        `Fue una jugada algo lenta${
          refSan ? ` que permite al rival activarse con ${refSan}` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) => `Ya encontraste la mejor jugada: ${bestSan}.`,
      castle: ({ bestSan }) =>
        `Juega ${bestSan} en su lugar para resguardar a tu rey y activar la torre.`,
      capture: ({ bestSan, bestCap }) =>
        `Juega ${bestSan} en su lugar para ganar el/la ${bestCap} rival.`,
      check: ({ bestSan }) =>
        `Juega ${bestSan} en su lugar para dar jaque y mantener la presión.`,
      promotion: ({ bestSan }) =>
        `Juega ${bestSan} en su lugar para coronar tu peón de inmediato.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Juega ${bestSan} en su lugar: llevar tu ${bestPiece} a ${toSq} controla mucho mejor el tablero.`,
    },
  },
  ru: {
    whatGood: (n, san) => `На ${n}-м ходу ${san} — спокойное и надёжное решение.`,
    whatMistake: (n, san, major) =>
      major
        ? `На ${n}-м ходу ${san} передал перевес сопернику.`
        : `На ${n}-м ходу ${san} дал сопернику лишнюю свободу.`,
    why: {
      good_exact: () => "Ваши фигуры действуют слаженно, и у соперника нет слабых целей.",
      good_solid: () => "Грамотный ход, сохраняющий устойчивую позицию.",
      walked_into_mate: ({ refSan }) =>
        `Король оказался под прямой матовой атакой${
          refSan ? `, начиная с ${refSan}` : ""
        }.`,
      missed_mate: ({ bestSan }) =>
        `У вас был форсированный мат ходом ${bestSan}, а этот ход дал сопернику спастись.`,
      hung_piece: ({ refSan, refCap }) =>
        `Фигура осталась без защиты: соперник сразу отвечает ${refSan} и выигрывает вашу фигуру (${refCap}).`,
      missed_capture: ({ bestSan, bestCap }) =>
        `Упущена отличная возможность: ходом ${bestSan} можно было забрать фигуру соперника (${bestCap}).`,
      allowed_check: ({ refSan }) =>
        `Соперник может сразу объявить шах ходом ${refSan} и перехватить инициативу.`,
      lost_advantage: () =>
        "У вас был ощутимый перевес, но этот ход оказался слишком пассивным.",
      passive_equal: () =>
        "В равной позиции этот ход нарушает взаимодействие фигур и отдаёт инициативу.",
      imprecise: ({ refSan }) =>
        `Этот ход немного медлительный${
          refSan ? ` и позволяет сопернику активизироваться ходом ${refSan}` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) => `Вы уже нашли лучший ход — ${bestSan}.`,
      castle: ({ bestSan }) =>
        `Вместо этого лучше сделать рокировку (${bestSan}), чтобы спрятать короля и подключить ладью.`,
      capture: ({ bestSan, bestCap }) =>
        `Вместо этого стоило сыграть ${bestSan} и забрать фигуру соперника (${bestCap}).`,
      check: ({ bestSan }) =>
        `Вместо этого лучше дать шах ходом ${bestSan} и не выпускать инициативу.`,
      promotion: ({ bestSan }) =>
        `Вместо этого сразу проведите пешку ходом ${bestSan}.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `Вместо этого лучше сыграть ${bestSan} — ${bestPiece} на поле ${toSq} работает намного сильнее.`,
    },
  },
  ja: {
    whatGood: (n, san) => `${n}手目の ${san} は落ち着いた良い手です。`,
    whatMistake: (n, san, major) =>
      major
        ? `${n}手目の ${san} で流れが相手に傾いてしまいました。`
        : `${n}手目の ${san} は相手に少し余裕を与えてしまいました。`,
    why: {
      good_exact: () => "駒の連携が良く、相手に隙を与えていません。",
      good_solid: () => "バランスを保った堅実な選択です。",
      walked_into_mate: ({ refSan }) =>
        `キングの守りが薄くなり、${
          refSan ? `${refSan} から始まる` : ""
        }チェックメイトの狙いを許してしまいました。`,
      missed_mate: ({ bestSan }) =>
        `${bestSan} で決められるチャンスがありましたが、相手を逃がしてしまいました。`,
      hung_piece: ({ refSan, refCap }) =>
        `駒の守りが外れてしまい、相手にすぐ ${refSan} で${refCap}を取られてしまいます。`,
      missed_capture: ({ bestSan, bestCap }) =>
        `${bestSan} で相手の${bestCap}を取れるチャンスを見逃してしまいました。`,
      allowed_check: ({ refSan }) =>
        `相手にすぐ ${refSan} でチェックをかけられ、主導権を握られてしまいます。`,
      lost_advantage: () =>
        "優勢な局面でしたが、少し受け身になって相手に盛り返されてしまいました。",
      passive_equal: () =>
        "互角の局面で駒の働きが弱くなり、相手に主導権を渡してしまいました。",
      imprecise: ({ refSan }) =>
        `少し動きが遅く${
          refSan ? `、相手に ${refSan} で主導権を取られてしまいます` : ""
        }。`,
    },
    better: {
      already_best: ({ bestSan }) => `すでに最善手の ${bestSan} を指せています。`,
      castle: ({ bestSan }) =>
        `代わりに ${bestSan} でキャスリングし、キングを安全な場所へ移しましょう。`,
      capture: ({ bestSan, bestCap }) =>
        `代わりに ${bestSan} で相手の${bestCap}を取るのが強力でした。`,
      check: ({ bestSan }) =>
        `代わりに ${bestSan} でチェックをかけ、相手にプレッシャーをかけ続けましょう。`,
      promotion: ({ bestSan }) => `代わりに ${bestSan} で早めに昇格させるのが決め手でした。`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `代わりに ${bestSan} と指して${bestPiece}を ${toSq} へ進めると、盤面をより良く支配できます。`,
    },
  },
  zh: {
    whatGood: (n, san) => `第 ${n} 步走 ${san} 很稳健。`,
    whatMistake: (n, san, major) =>
      major
        ? `第 ${n} 步走 ${san} 让局势转向了对手一边。`
        : `第 ${n} 步走 ${san} 给了对手一些喘息和反击的机会。`,
    why: {
      good_exact: () => "你的子力配合非常流畅，没有给对手留下破绽。",
      good_solid: () => "这是一步扎实的好棋，稳住了局面。",
      walked_into_mate: ({ refSan }) =>
        `王的安全受到严重威胁，对手可以${
          refSan ? `从 ${refSan} 开始` : ""
        }直接组织杀王。`,
      missed_mate: ({ bestSan }) =>
        `这步原本有 ${bestSan} 可以直接将杀，可惜错过了机会。`,
      hung_piece: ({ refSan, refCap }) =>
        `棋子缺少保护：对手可以立刻走 ${refSan} 吃掉你的${refCap}。`,
      missed_capture: ({ bestSan, bestCap }) =>
        `错失了战术机会——走 ${bestSan} 可以直接赢得对手的${bestCap}。`,
      allowed_check: ({ refSan }) =>
        `对手可以立刻用 ${refSan} 将军，顺势夺走主动权。`,
      lost_advantage: () => "你原本占据优势，但这步偏于保守，让对手缓过来了。",
      passive_equal: () => "在均势局面中，这步削弱了子力配合，把主动权交给了对手。",
      imprecise: ({ refSan }) =>
        `这步节奏稍慢${refSan ? `，让对手可以用 ${refSan} 抢先展开进攻` : ""}。`,
    },
    better: {
      already_best: ({ bestSan }) => `你已经找到了最佳着法：${bestSan}。`,
      castle: ({ bestSan }) => `建议改走 ${bestSan} 进行王车易位，保护王的安全并出动车。`,
      capture: ({ bestSan, bestCap }) => `建议改走 ${bestSan}，直接赢得对手的${bestCap}。`,
      check: ({ bestSan }) => `建议改走 ${bestSan} 将军，继续向对手施压。`,
      promotion: ({ bestSan }) => `建议改走 ${bestSan} 立刻升变，锁定胜局。`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `建议改走 ${bestSan}，把你的${bestPiece}放到 ${toSq} 会让局面更主动。`,
    },
  },
  ko: {
    whatGood: (n, san) => `${n}번째 수 ${san}은 차분하고 안정적인 선택이었습니다.`,
    whatMistake: (n, san, major) =>
      major
        ? `${n}번째 수 ${san} 때문에 흐름이 상대 쪽으로 기울었습니다.`
        : `${n}번째 수 ${san}은 상대에게 여유를 조금 내어준 수였습니다.`,
    why: {
      good_exact: () => "기물들의 호흡이 잘 맞고 상대에게 빈틈을 주지 않았습니다.",
      good_solid: () => "균형을 잘 지켜낸 탄탄한 수입니다.",
      walked_into_mate: ({ refSan }) =>
        `킹이 위험하게 노출되어${
          refSan ? ` ${refSan}으로 시작하는` : ""
        } 체크메이트 공격을 허용했습니다.`,
      missed_mate: ({ bestSan }) =>
        `${bestSan}으로 경기를 끝낼 수 있는 기회가 있었는데 놓쳤습니다.`,
      hung_piece: ({ refSan, refCap }) =>
        `기물이 보호받지 못해 상대가 곧바로 ${refSan}으로 내 ${refCap}을 잡을 수 있습니다.`,
      missed_capture: ({ bestSan, bestCap }) =>
        `좋은 기회를 놓쳤습니다. ${bestSan}으로 상대의 ${bestCap}을 잡을 수 있었어요.`,
      allowed_check: ({ refSan }) =>
        `상대가 바로 ${refSan}으로 체크를 걸어 주도권을 가져갈 수 있습니다.`,
      lost_advantage: () =>
        "유리한 흐름이었는데 이 수가 다소 소극적이어서 상대에게 반격할 틈을 주었습니다.",
      passive_equal: () =>
        "팽팽한 상황에서 기물 배치가 흐트러지며 주도권을 넘겨주었습니다.",
      imprecise: ({ refSan }) =>
        `조금 느린 수였습니다${
          refSan ? `. 상대가 ${refSan}으로 먼저 활발하게 움직일 수 있어요` : ""
        }.`,
    },
    better: {
      already_best: ({ bestSan }) => `이미 가장 좋은 수인 ${bestSan}을 찾아내셨습니다.`,
      castle: ({ bestSan }) =>
        `대신 ${bestSan}으로 캐슬링해 킹을 안전하게 지키고 룩을 꺼내세요.`,
      capture: ({ bestSan, bestCap }) =>
        `대신 ${bestSan}으로 상대의 ${bestCap}을 잡는 것이 훨씬 강력했습니다.`,
      check: ({ bestSan }) =>
        `대신 ${bestSan}으로 체크를 걸어 상대를 계속 압박하는 편이 좋았습니다.`,
      promotion: ({ bestSan }) => `대신 ${bestSan}으로 바로 승진시키는 것이 결정적이었습니다.`,
      positional: ({ bestSan, bestPiece, toSq }) =>
        `대신 ${bestSan}으로 ${bestPiece}을 ${toSq} 칸에 두면 보드를 훨씬 잘 장악할 수 있습니다.`,
    },
  },
};

/**
 * Produces natural, teacher-style human feedback with zero numerical jargon.
 */
export function buildCoachLesson(
  record: MoveAnalysisRecord,
  lang: Language
): CoachLessonExplanation {
  const moverIsWhite = record.moverColor === "white";
  const moveLabel = `${record.moveNumber}${moverIsWhite ? "." : "…"} ${
    record.moveSan
  }`;

  const playedInfo = describeMove(record.fenBefore, record.moveUci, lang);
  const bestInfo = record.bestMoveUci
    ? describeMove(record.fenBefore, record.bestMoveUci, lang)
    : null;

  const refUci = record.topLinesAfter[0]?.pv[0] ?? null;
  const refInfo = refUci ? describeMove(record.fenAfter, refUci, lang) : null;
  const refutationSan =
    record.topLinesAfter[0]?.pv && record.topLinesAfter[0].pv.length > 0
      ? pvUciToSan(record.fenAfter, record.topLinesAfter[0].pv, 3).join(" ")
      : null;

  const beforePawns = evalToPawns(record.evalBeforeWhite, moverIsWhite);
  const afterPawns = evalToPawns(record.evalAfterWhite, moverIsWhite);

  const beforeMateForMover =
    record.evalBeforeWhite.type === "mate" &&
    (moverIsWhite
      ? record.evalBeforeWhite.value > 0
      : record.evalBeforeWhite.value < 0);
  const afterMateAgainstMover =
    record.evalAfterWhite.type === "mate" &&
    (moverIsWhite
      ? record.evalAfterWhite.value < 0
      : record.evalAfterWhite.value > 0);
  const afterMateForMover =
    record.evalAfterWhite.type === "mate" &&
    (moverIsWhite
      ? record.evalAfterWhite.value > 0
      : record.evalAfterWhite.value < 0);

  const isMistakeOrWorse =
    record.classification === "inaccuracy" ||
    record.classification === "mistake" ||
    record.classification === "blunder";

  const isMajor =
    record.classification === "blunder" || record.classification === "mistake";

  let whyKey: MistakeReason;
  if (!isMistakeOrWorse) {
    whyKey = record.cpLoss <= 10 ? "good_exact" : "good_solid";
  } else if (afterMateAgainstMover) {
    whyKey = "walked_into_mate";
  } else if (beforeMateForMover && !afterMateForMover) {
    whyKey = "missed_mate";
  } else if (refInfo?.capturedName) {
    whyKey = "hung_piece";
  } else if (bestInfo?.capturedName && !playedInfo?.capturedName) {
    whyKey = "missed_capture";
  } else if (refInfo?.givesCheck) {
    whyKey = "allowed_check";
  } else if (beforePawns >= 1.8 && afterPawns <= 0.6) {
    whyKey = "lost_advantage";
  } else if (beforePawns >= -0.6 && afterPawns <= -1.8) {
    whyKey = "passive_equal";
  } else {
    whyKey = "imprecise";
  }

  let betterKey: BestMoveReason = "positional";
  if (!bestInfo || record.bestMoveUci === record.moveUci) {
    betterKey = "already_best";
  } else if (bestInfo.isCastle) {
    betterKey = "castle";
  } else if (bestInfo.capturedName) {
    betterKey = "capture";
  } else if (bestInfo.givesCheck) {
    betterKey = "check";
  } else if (bestInfo.isPromotion) {
    betterKey = "promotion";
  }

  const p = COACH_PHRASES[lang];
  const whatHappened = isMistakeOrWorse
    ? p.whatMistake(record.moveNumber, record.moveSan, isMajor)
    : p.whatGood(record.moveNumber, record.moveSan);

  const whyMistake = p.why[whyKey]({
    san: record.moveSan,
    refSan: refInfo?.san ?? "",
    refCap: refInfo?.capturedName ?? "",
    bestSan: bestInfo?.san ?? "",
    bestCap: bestInfo?.capturedName ?? "",
  });

  const betterMoveSummary = p.better[betterKey]({
    bestSan: bestInfo?.san ?? record.moveSan,
    bestPiece: bestInfo?.pieceName ?? "",
    bestCap: bestInfo?.capturedName ?? "",
    toSq: bestInfo?.toSquare ?? "",
  });

  return {
    moveLabel,
    whatHappened,
    whyMistake,
    betterMoveSummary,
    refutationSan,
    bestMoveSan: bestInfo?.san ?? record.bestMoveUci,
    isMistakeOrWorse,
  };
}
