// Conjugation: every form of a verb or adjective is generated from its
// dictionary form and its group. Words that break the rules are listed in the
// override tables below, and the table marks those rows.
//
// conjugate(category, entry) → null for categories without forms (nouns), or
//   { plain:  { <slot>: { romaji, ja } },
//     polite: { <slot>: { romaji, ja } },
//     special: "what's unusual about it" | null,  // override used → row marker
//     error:   "why it can't be conjugated" | null,
//     explain: [{ form, rule, example }] }          // shown in the notes area
//
// `explain` uses a small set of named display rules (the te-form ones are
// Cure Dolly's), whatever the code does internally to produce the form.
//
// Slots match CATEGORIES in app.js. The plain "base" slot is the word itself,
// so it isn't generated. Japanese is only generated when the word has some.

globalThis.conjugate = (() => {
  // ---- Display rules -------------------------------------------------------
  // How each form is explained to a learner. The te-form rules follow Cure Dolly.
  const TE = {
    tte: "u, tsu, ru → tte",
    nde: "nu, bu, mu → nde",
    ite: "ku/gu → ite/ide",
    shite: "su → shite",
    ichidan: "ichidan: ru → te",
  };

  // ---- Godan -------------------------------------------------------------
  // [romaji ending, kana ending, negative (a-row), polite stem (i-row), te, past,
  //  te-form display rule]
  // Order matters: "tsu" must be checked before "su", and everything before "u".
  const GODAN = [
    ["tsu", "つ", ["ta", "た"], ["chi", "ち"], ["tte", "って"], ["tta", "った"], TE.tte],
    ["su", "す", ["sa", "さ"], ["shi", "し"], ["shite", "して"], ["shita", "した"], TE.shite],
    ["ku", "く", ["ka", "か"], ["ki", "き"], ["ite", "いて"], ["ita", "いた"], TE.ite],
    ["gu", "ぐ", ["ga", "が"], ["gi", "ぎ"], ["ide", "いで"], ["ida", "いだ"], TE.ite],
    ["mu", "む", ["ma", "ま"], ["mi", "み"], ["nde", "んで"], ["nda", "んだ"], TE.nde],
    ["bu", "ぶ", ["ba", "ば"], ["bi", "び"], ["nde", "んで"], ["nda", "んだ"], TE.nde],
    ["nu", "ぬ", ["na", "な"], ["ni", "に"], ["nde", "んで"], ["nda", "んだ"], TE.nde],
    ["ru", "る", ["ra", "ら"], ["ri", "り"], ["tte", "って"], ["tta", "った"], TE.tte],
    ["u", "う", ["wa", "わ"], ["i", "い"], ["tte", "って"], ["tta", "った"], TE.tte],
  ];

  // Godan verbs that break the pattern, by romaji. Each replaces some of the
  // pieces the forms are built from (neg, masu, te, ta) with
  // [romaji, (Japanese minus its last kana) → Japanese].
  const GODAN_OVERRIDES = {
    iku: {
      note: "te-form and past are itte, itta (not iite, iita)",
      te: ["itte", (s) => s + "って"],
      ta: ["itta", (s) => s + "った"],
    },
    aru: {
      note: "negative is nai, nakatta (not aranai)",
      neg: ["", () => ""],
    },
    irassharu: { note: "polite is irasshaimasu (not irassharimasu)", masu: ["irasshai", (s) => s + "い"] },
    kudasaru: { note: "polite is kudasaimasu (not kudasarimasu)", masu: ["kudasai", (s) => s + "い"] },
    nasaru: { note: "polite is nasaimasu (not nasarimasu)", masu: ["nasai", (s) => s + "い"] },
    ossharu: { note: "polite is osshaimasu (not ossharimasu)", masu: ["osshai", (s) => s + "い"] },
    gozaru: { note: "polite is gozaimasu (not gozarimasu)", masu: ["gozai", (s) => s + "い"] },
  };

  // ---- Irregular ---------------------------------------------------------
  // Matched by ending, so compounds work too: "benkyou suru" → "benkyou shimasu".
  // `ja` lists each way of writing it, with its pieces.
  const IRREGULAR = [
    {
      romaji: "suru",
      note: "irregular: shinai, shimasu, shite",
      r: { neg: "shi", masu: "shi", te: "shite", ta: "shita" },
      ja: { "する": { neg: "し", masu: "し", te: "して", ta: "した" } },
    },
    {
      romaji: "kuru",
      note: "irregular: konai, kimasu, kite (来 is read ko / ki)",
      r: { neg: "ko", masu: "ki", te: "kite", ta: "kita" },
      ja: {
        "来る": { neg: "来", masu: "来", te: "来て", ta: "来た" },
        "くる": { neg: "こ", masu: "き", te: "きて", ta: "きた" },
      },
    },
  ];

  // ---- い-adjectives -----------------------------------------------------
  // Replaces the stem the past / negative forms are built on.
  const yo = (s) => (s.endsWith("い") ? s.slice(0, -1) + "よ" : s); // いい → よ, 良 stays 良
  const I_ADJ_OVERRIDES = {
    ii: { note: "conjugates as yoi: yokatta, yokunai, yokute", stem: ["yo", yo] },
    kakkoii: { note: "conjugates as kakkoyoi: kakkoyokatta, kakkoyokunai, kakkoyokute", stem: ["kakkoyo", yo] },
  };

  // ---- Building forms ----------------------------------------------------

  // A piece of a word in both scripts; ja is null when there's no Japanese.
  const piece = (romaji, ja) => ({ romaji, ja });
  const join = (p, romaji, ja) => piece(p.romaji + romaji, p.ja == null ? null : p.ja + ja);
  // Japanese minus its last `n` characters, or null when there's none.
  const cut = (ja, n) => (ja == null ? null : ja.slice(0, -n));

  function verbForms({ neg, masu, te, ta }) {
    return {
      plain: {
        past: ta,
        negative: join(neg, "nai", "ない"),
        pastNegative: join(neg, "nakatta", "なかった"),
        teForm: te,
        continuous: join(te, "iru", "いる"),
        pastContinuous: join(te, "ita", "いた"),
        continuousNegative: join(te, "inai", "いない"),
        pastContinuousNegative: join(te, "inakatta", "いなかった"),
      },
      polite: {
        base: join(masu, "masu", "ます"),
        past: join(masu, "mashita", "ました"),
        negative: join(masu, "masen", "ません"),
        pastNegative: join(masu, "masen deshita", "ませんでした"),
        continuous: join(te, "imasu", "います"),
        pastContinuous: join(te, "imashita", "いました"),
        continuousNegative: join(te, "imasen", "いません"),
        pastContinuousNegative: join(te, "imasen deshita", "いませんでした"),
      },
    };
  }

  function iAdjectiveForms(stem, word) {
    return {
      plain: {
        past: join(stem, "katta", "かった"),
        negative: join(stem, "kunai", "くない"),
        pastNegative: join(stem, "kunakatta", "くなかった"),
        teForm: join(stem, "kute", "くて"),
        teFormNegative: join(stem, "kunakute", "くなくて"),
      },
      polite: {
        base: join(word, " desu", "です"),
        past: join(stem, "katta desu", "かったです"),
        negative: join(stem, "kunai desu", "くないです"),
        pastNegative: join(stem, "kunakatta desu", "くなかったです"),
      },
    };
  }

  function naAdjectiveForms(word) {
    return {
      plain: {
        past: join(word, " datta", "だった"),
        negative: join(word, " ja nai", "じゃない"),
        pastNegative: join(word, " ja nakatta", "じゃなかった"),
        teForm: join(word, " de", "で"),
        teFormNegative: join(word, " ja nakute", "じゃなくて"),
      },
      polite: {
        base: join(word, " desu", "です"),
        past: join(word, " deshita", "でした"),
        negative: join(word, " ja arimasen", "じゃありません"),
        pastNegative: join(word, " ja arimasen deshita", "じゃありませんでした"),
      },
    };
  }

  // ---- Results -----------------------------------------------------------

  const failed = (error) => ({ plain: {}, polite: {}, special: null, error, explain: [] });
  function done(forms, special, explain) {
    const finish = (row) => Object.fromEntries(Object.entries(row)
      .map(([k, p]) => [k, { romaji: p.romaji, ja: p.ja ?? "" }]));
    return { plain: finish(forms.plain), polite: finish(forms.polite), special: special ?? null, error: null, explain };
  }

  // The rules behind a verb's forms, with this word as the example.
  // `how` gives the rules that depend on the group: { te, neg, masu }.
  function explainVerb(word, f, how) {
    const r = (row, key) => f[row][key].romaji;
    const w = word.romaji;
    return [
      { form: "te-form", rule: how.te, example: `${w} → ${r("plain", "teForm")}` },
      { form: "past", rule: "te-form with a: te → ta, de → da", example: `${r("plain", "teForm")} → ${r("plain", "past")}` },
      { form: "negative", rule: how.neg, example: `${w} → ${r("plain", "negative")}` },
      { form: "past negative", rule: "nai → nakatta", example: `${r("plain", "negative")} → ${r("plain", "pastNegative")}` },
      { form: "continuous", rule: "te-form + iru (iru then changes like an ichidan verb)",
        example: `${r("plain", "teForm")} → ${r("plain", "continuous")}, ${r("plain", "continuousNegative")}` },
      { form: "polite", rule: how.masu, example: `${w} → ${r("polite", "base")}` },
      { form: "polite past / negative", rule: "masu → mashita, masen, masen deshita",
        example: `${r("polite", "base")} → ${r("polite", "past")}, ${r("polite", "negative")}` },
    ];
  }

  function explainAdjective(word, f, how) {
    const r = (row, key) => f[row][key].romaji;
    const w = word.romaji;
    return [
      { form: "past", rule: how.past, example: `${w} → ${r("plain", "past")}` },
      { form: "negative", rule: how.neg, example: `${w} → ${r("plain", "negative")}` },
      { form: "past negative", rule: how.pastNeg, example: `${r("plain", "negative")} → ${r("plain", "pastNegative")}` },
      { form: "polite", rule: how.polite, example: `${w} → ${r("polite", "base")}` },
      { form: "te-form", rule: how.te, example: `${w} → ${r("plain", "teForm")}` },
      { form: "te-form negative", rule: how.teNeg, example: `${r("plain", "negative")} → ${r("plain", "teFormNegative")}` },
    ];
  }

  // Build forms + explanation in one go.
  function verb(word, pieces, how, special) {
    const forms = verbForms(pieces);
    return done(forms, special, explainVerb(word, forms, how));
  }

  function conjugateVerb(type, word) {
    const { romaji: r, ja } = word;

    if (type === "ichidan") {
      if (!/[ei]ru$/.test(r)) return failed("ichidan verbs end in -eru or -iru");
      if (ja != null && !ja.endsWith("る")) return failed("the Japanese should end in る");
      const stem = piece(r.slice(0, -2), cut(ja, 1));
      return verb(word, {
        neg: stem, masu: stem, te: join(stem, "te", "て"), ta: join(stem, "ta", "た"),
      }, { te: TE.ichidan, neg: "ichidan: ru → nai", masu: "ichidan: ru → masu" });
    }

    if (type === "godan") {
      const ending = GODAN.find(([end]) => r.endsWith(end));
      if (!ending) return failed("godan verbs end in -u, -ku, -gu, -su, -tsu, -nu, -bu, -mu or -ru");
      const [end, kana, a, i, te, ta, teRule] = ending;
      if (ja != null && !ja.endsWith(kana)) return failed(`the Japanese should end in ${kana} to match -${end}`);
      const stemR = r.slice(0, -end.length);
      const stemJ = cut(ja, 1);
      const make = ([rEnd, jEnd]) => piece(stemR + rEnd, stemJ == null ? null : stemJ + jEnd);
      const pieces = { neg: make(a), masu: make(i), te: make(te), ta: make(ta) };
      const how = {
        te: teRule,
        neg: end === "u" ? "u-row → a-row + nai (u becomes wa)" : `u-row → a-row + nai (${end} → ${a[0]})`,
        masu: `u-row → i-row + masu (${end} → ${i[0]})`,
      };
      const override = GODAN_OVERRIDES[r];
      for (const key of Object.keys(pieces)) {
        if (!override?.[key]) continue;
        const [oR, oJ] = override[key];
        pieces[key] = piece(oR, stemJ == null ? null : oJ(stemJ));
        // The display rule for that form becomes the exception.
        const shown = { neg: "neg", masu: "masu", te: "te", ta: "te" }[key];
        how[shown] = `exception: ${override.note}`;
      }
      return verb(word, pieces, how, override?.note);
    }

    if (type === "irregular") {
      const irr = IRREGULAR.find((x) => r.endsWith(x.romaji));
      if (!irr) return failed("only suru, kuru and words ending in them are irregular; others need adding to conjugate.js");
      const spelling = ja == null ? null : Object.keys(irr.ja).find((k) => ja.endsWith(k));
      if (ja != null && !spelling) return failed(`the Japanese should end in ${Object.keys(irr.ja).join(" or ")}`);
      const prefixR = r.slice(0, -irr.romaji.length);
      const prefixJ = spelling && ja.slice(0, -spelling.length);
      const pieces = Object.fromEntries(Object.keys(irr.r).map((k) =>
        [k, piece(prefixR + irr.r[k], spelling ? prefixJ + irr.ja[spelling][k] : null)]));
      const how = {
        te: `irregular: ${irr.romaji} → ${irr.r.te}`,
        neg: `irregular: ${irr.romaji} → ${irr.r.neg}nai`,
        masu: `irregular: ${irr.romaji} → ${irr.r.masu}masu`,
      };
      return verb(word, pieces, how, irr.note);
    }

    return failed("pick a verb group");
  }

  function conjugateAdjective(type, word) {
    const { romaji: r, ja } = word;
    if (type === "i") {
      if (!r.endsWith("i")) return failed("い-adjectives end in -i");
      if (ja != null && !ja.endsWith("い")) return failed("the Japanese should end in い");
      const override = I_ADJ_OVERRIDES[r];
      const stem = override
        ? piece(override.stem[0], ja == null ? null : override.stem[1](cut(ja, 1)))
        : piece(r.slice(0, -1), cut(ja, 1));
      const forms = iAdjectiveForms(stem, word);
      const how = override
        ? { past: `exception: ${override.note}`, neg: `exception: ${override.note}`, te: `exception: ${override.note}` }
        : { past: "drop i → katta", neg: "drop i → kunai", te: "drop i → kute" };
      return done(forms, override?.note, explainAdjective(word, forms, {
        ...how, pastNeg: "kunai → kunakatta", polite: "add desu", teNeg: "kunai → kunakute",
      }));
    }
    if (type === "na") {
      const forms = naAdjectiveForms(word);
      return done(forms, null, explainAdjective(word, forms, {
        past: "add datta", neg: "add ja nai", pastNeg: "ja nai → ja nakatta",
        te: "add de", teNeg: "ja nai → ja nakute",
        polite: "add desu (deshita, ja arimasen, ja arimasen deshita)",
      }));
    }
    return failed("pick an adjective type");
  }

  return function conjugate(category, entry) {
    const word = piece(entry.romaji || "", entry.ja || null);
    if (category === "verbs") return conjugateVerb(entry.type, word);
    if (category === "adjectives") return conjugateAdjective(entry.type, word);
    return null;
  };
})();
