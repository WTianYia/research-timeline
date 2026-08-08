import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseCSV } from "../js/timeline-core.js";
import {
  centerMemberFromFolder,
  deriveCenterMembers,
  buildCitationEdges,
  buildLaneRelationGraph,
  classifyAntigravityResult,
  applySourceIntegrityOverrides,
  abstractFromCompatibleMetadata,
  collectTypedRelations,
  extractMentionContext,
  extractPaperAbstract,
  selectBestAbstract,
  classifyRelation,
  matchLocalSources,
  metadataTitleMatches,
  metadataProviderLabel,
  metadataCacheNeedsRefresh,
  metadataFromOpenAlex,
  mergeBibliographicMetadata,
  isPdfPayload,
  normalizeTitle,
  normalizeDoi,
  reconstructOpenAlexAbstract,
  stripJatsMarkup,
  serializeCSVRows,
  titleFromSourcePdf,
} from "../scripts/life-science/lib.mjs";
import {
  ANTIGRAVITY_MODEL,
  antigravityInputFingerprint,
  cachedAntigravityInsightMatches,
  compactPaperEvidence,
  sanitizeAntigravityInsight,
  validateAntigravityInsight,
} from "../scripts/life-science/antigravity-enrich.mjs";

test("source PDF names yield the paper title without year and first author", () => {
  assert.equal(
    titleFromSourcePdf("2020_Li_Minimization of Fraction Function Penalty in Compressed Sensing.pdf"),
    "Minimization of Fraction Function Penalty in Compressed Sensing",
  );
  assert.equal(
    titleFromSourcePdf("None_Shigang Yue_A Collision Detection System for a Mobile Robot Inspired by the Locust Visual System.pdf"),
    "A Collision Detection System for a Mobile Robot Inspired by the Locust Visual System",
  );
});

test("title normalization tolerates typography but does not collapse distinct words", () => {
  assert.equal(
    normalizeTitle("Redundant robot manipulators with joint and link flexibility—I. Dynamic motion planning"),
    normalizeTitle("Redundant Robot Manipulators with Joint and Link Flexibility - I: Dynamic Motion Planning"),
  );
  assert.notEqual(normalizeTitle("neural network"), normalizeTitle("neural networks"));
});

test("OpenAlex inverted abstracts are reconstructed in word order", () => {
  const inverted = { A: [0, 3], compact: [1], abstract: [2], works: [4] };
  assert.equal(reconstructOpenAlexAbstract(inverted), "A compact abstract A works");
  assert.equal(reconstructOpenAlexAbstract(null), "");
});

test("Crossref JATS abstracts become readable plain text", () => {
  assert.equal(stripJatsMarkup("<jats:p>A <jats:bold>useful</jats:bold> result.</jats:p>"), "A useful result.");
});

test("fallback abstracts are accepted only when their metadata title matches the paper", () => {
  const paper = { title: "Canonical research paper" };
  assert.equal(abstractFromCompatibleMetadata(paper, {
    status: "matched",
    metadata: { title: "Canonical research paper", abstract: "Verified abstract." },
  }), "Verified abstract.");
  assert.equal(abstractFromCompatibleMetadata(paper, {
    status: "matched",
    metadata: { title: "A different paper", abstract: "Wrong abstract." },
  }), "");
});

test("download validation accepts only real PDF payloads", () => {
  assert.equal(isPdfPayload(Buffer.from("%PDF-1.7\n")), true);
  assert.equal(isPdfPayload(Buffer.from("<html>blocked</html>")), false);
});

test("DOIs are normalized for stable metadata lookup", () => {
  assert.equal(normalizeDoi("https://doi.org/10.1000/ABC.1"), "10.1000/abc.1");
  assert.equal(normalizeDoi("doi: 10.1000/XYZ"), "10.1000/xyz");
  assert.equal(normalizeDoi(null), "");
  assert.equal(normalizeDoi(undefined), "");
  assert.equal(normalizeDoi("null"), "");
  assert.equal(normalizeDoi(" N/A "), "");
});

test("curated metadata keeps its authoritative provenance label", () => {
  assert.equal(metadataProviderLabel({ status: "matched", matchMode: "doi" }), "OpenAlex");
  assert.equal(metadataProviderLabel({ status: "curated", matchMode: "official-publisher" }), "权威出版商校订");
  assert.equal(metadataProviderLabel({ status: "curated", matchMode: "author-public-extended-abstract" }), "作者公开资料校订");
  assert.equal(metadataProviderLabel({ status: "curated", matchMode: "verified-local-fulltext" }), "本地全文校订");
});

test("negative metadata caches are retried when a canonical DOI is newly supplied", () => {
  const paper = { title: "Canonical title", doi: "10.1000/NEW.1" };
  assert.equal(metadataCacheNeedsRefresh(null, paper), true);
  assert.equal(metadataCacheNeedsRefresh({ status: "not-found" }, paper), true);
  assert.equal(metadataCacheNeedsRefresh({ status: "not-found", queryDoi: "10.1000/new.1" }, paper), false);
  assert.equal(metadataCacheNeedsRefresh({ status: "not-found" }, { ...paper, doi: "" }), false);
  assert.equal(metadataCacheNeedsRefresh({ status: "matched", metadata: { title: "Canonical title" } }, paper), false);
});

test("OpenAlex records retain abstract, topics and referenced works", () => {
  const result = metadataFromOpenAlex({
    id: "https://openalex.org/W1",
    doi: "https://doi.org/10.1000/ABC.1",
    display_name: "A paper",
    publication_year: 2024,
    abstract_inverted_index: { Useful: [0], result: [1] },
    topics: [{ display_name: "Machine vision", score: 0.8 }],
    authorships: [
      { author: { display_name: "Jigen Peng" }, institutions: [{ display_name: "Guangzhou University" }] },
      { author: { display_name: "Chao Yuan" }, institutions: [{ display_name: "Guangzhou University" }] },
    ],
    referenced_works: ["https://openalex.org/W0"],
    cited_by_count: 12,
    primary_location: { landing_page_url: "https://example.test/paper" },
    best_oa_location: { landing_page_url: "https://repository.test/paper", pdf_url: "https://repository.test/paper.pdf" },
  });
  assert.deepEqual(result, {
    openAlexId: "W1",
    doi: "10.1000/abc.1",
    title: "A paper",
    year: 2024,
    abstract: "Useful result",
    topics: ["Machine vision"],
    authors: ["Jigen Peng", "Chao Yuan"],
    institutions: ["Guangzhou University"],
    referencedWorks: ["W0"],
    citedByCount: 12,
    landingPage: "https://example.test/paper",
    openAccessUrl: "https://repository.test/paper",
    pdfUrl: "https://repository.test/paper.pdf",
  });
});

test("local source matching is exact and records member, relevance and files", () => {
  const papers = [
    { id: "L001", title: "A compact paper" },
    { id: "L002", title: "An unmatched paper" },
  ];
  const records = [
    {
      member: "01_彭济根",
      level: "直接相关",
      source_pdf: "C:/papers/2024_Peng_A compact paper.pdf",
      markdown: "C:/markdown/A compact paper.md",
      state: "downloaded",
    },
  ];
  const result = matchLocalSources(papers, records);
  assert.deepEqual(result.matches.L001, {
    member: "彭济根",
    relevance: "直接相关",
    pdf: "C:/papers/2024_Peng_A compact paper.pdf",
    markdown: "C:/markdown/A compact paper.md",
  });
  assert.deepEqual(result.unmatchedPaperIds, ["L002"]);
  assert.deepEqual(result.unusedRecordTitles, []);
});

test("audited source overrides remove mislabeled files and reassign verified versions", () => {
  const result = applySourceIntegrityOverrides({
    matches: {
      L1: { pdf: "2020_A_Canonical title.pdf", markdown: "wrong.md" },
      L2: { pdf: "2021_B_Trusted title.pdf", markdown: "trusted.md" },
    },
    unmatchedPaperIds: [],
    unusedRecordTitles: [],
  }, {
    exclusions: {
      L1: { expectedTitle: "Canonical title", observedTitle: "Different paper" },
    },
    reassignments: {
      L3: { sourceTitle: "Verified preprint title" },
    },
  }, [{
    member: "01_彭济根",
    level: "直接相关",
    source_pdf: "2022_A_Verified preprint title.pdf",
    markdown: "verified.md",
  }]);
  assert.deepEqual(Object.keys(result.matches), ["L2", "L3"]);
  assert.equal(result.matches.L3.markdown, "verified.md");
  assert.deepEqual(result.unmatchedPaperIds, ["L1"]);
  assert.deepEqual(result.unusedRecordTitles, ["Canonical title"]);
  assert.deepEqual(result.excludedPaperIds, ["L1"]);
  assert.deepEqual(result.reassignedPaperIds, ["L3"]);
});

test("center member folder labels are normalized", () => {
  assert.equal(centerMemberFromFolder("01_彭济根"), "彭济根");
  assert.equal(centerMemberFromFolder("12_李海洋"), "李海洋");
});

test("relations distinguish raw citations from evidence-backed lineage", () => {
  assert.deepEqual(classifyRelation({ cited: true }), {
    type: "citation",
    label: "引用",
    showOnTimeline: false,
  });
  assert.deepEqual(classifyRelation({ cited: true, evidence: "在上一方法上加入时滞项", mechanism: "method-extension" }), {
    type: "method-extension",
    label: "方法扩展",
    showOnTimeline: true,
  });
  assert.throws(
    () => classifyRelation({ cited: false, evidence: "", mechanism: "method-extension" }),
    /requires evidence/i,
  );
});

test("citation edges are built only from in-corpus OpenAlex references", () => {
  const metadata = {
    L1: { status: "matched", metadata: { openAlexId: "W1", referencedWorks: [] } },
    L2: { status: "matched", metadata: { openAlexId: "W2", referencedWorks: ["W1", "W999"] } },
    L3: { status: "not-found" },
  };
  assert.deepEqual(buildCitationEdges(metadata), [{ source: "L1", target: "L2" }]);
});

test("citation edges ignore OpenAlex records whose titles do not match the canonical paper", () => {
  const papers = [
    { id: "L1", title: "A canonical source paper" },
    { id: "L2", title: "A canonical target paper" },
  ];
  const metadata = {
    L1: { status: "matched", metadata: { openAlexId: "W1", title: "An unrelated source", referencedWorks: [] } },
    L2: { status: "matched", metadata: { openAlexId: "W2", title: "A canonical target paper", referencedWorks: ["W1"] } },
  };
  assert.deepEqual(buildCitationEdges(metadata, papers), []);
});

test("life-science profile enables evidence-aware details and typed relations", async () => {
  const profiles = JSON.parse(await readFile(new URL("../data/profiles.json", import.meta.url), "utf8"));
  const life = profiles.find((profile) => profile.id === "life-science");
  assert.deepEqual(life.features, {
    insights: true,
    laneRelations: true,
    sourceCoverage: true,
    sourceAbstracts: true,
    typedRelations: true,
  });
});

test("timeline loads source provenance, typed lineage and raw citations separately", async () => {
  const script = await readFile(new URL("../js/timeline.js", import.meta.url), "utf8");
  assert.match(script, /source-coverage\.json/);
  assert.match(script, /source-abstracts\.json/);
  assert.match(script, /relations\.json/);
  assert.match(script, /citations\.json/);
  assert.match(script, /中心成员/);
  assert.match(script, /证据来源/);
  assert.match(script, /引用自/);
  assert.match(script, /被引用/);
  assert.match(script, /paper\.sourceAbstract\?\.text/);
  assert.match(script, /原文摘要/);
});

test("source abstract index covers every life-science paper and records provenance", async () => {
  const papers = parseCSV(await readFile(new URL("../data/life-science/papers.csv", import.meta.url), "utf8"));
  const sourceCoverage = JSON.parse(await readFile(new URL("../data/life-science/source-coverage.json", import.meta.url), "utf8"));
  const sourceAbstracts = JSON.parse(await readFile(new URL("../data/life-science/source-abstracts.json", import.meta.url), "utf8"));
  assert.equal(Object.keys(sourceAbstracts.abstracts).length, papers.length);
  assert.equal(sourceAbstracts.totals.papers, papers.length);
  assert.ok(sourceAbstracts.totals.withText / papers.length >= 0.85);
  assert.equal(sourceAbstracts.totals.withText + sourceAbstracts.totals.missing, papers.length);
  assert.equal(
    sourceAbstracts.totals.fromCuratedMetadata,
    Object.values(sourceAbstracts.abstracts).filter((entry) => entry.provider.endsWith("校订")).length,
  );
  for (const entry of Object.values(sourceAbstracts.abstracts)) {
    assert.ok(["fulltext", "open-access-fulltext", "abstract", "bibliographic-metadata"].includes(entry.sourceMode));
    if (entry.text) assert.ok(entry.provider);
  }
  assert.equal(sourceAbstracts.abstracts.L102.provider, "权威出版商校订");
  assert.equal(sourceAbstracts.abstracts.L210.provider, "作者公开资料校订");
  for (const id of ["L047", "L071", "L081", "L242", "L253", "L283", "L359"]) {
    assert.notEqual(sourceCoverage.sources[id].evidenceMode, "fulltext", `${id} must not use its mismatched or supplemental local file as full text`);
  }
});

test("audited life-science corpus contains only canonical research papers in reviewed lanes", async () => {
  const papers = parseCSV(await readFile(new URL("../data/life-science/papers.csv", import.meta.url), "utf8"));
  const directions = JSON.parse(await readFile(new URL("../data/life-science/directions.json", import.meta.url), "utf8"));
  const audit = JSON.parse(await readFile(new URL("../data/life-science/corpus-audit-overrides.json", import.meta.url), "utf8"));
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  const validDirections = new Set(directions.map((direction) => direction.id));
  assert.equal(papers.length, 385);
  assert.equal(paperById.size, papers.length);
  for (const id of [
    ...Object.keys(audit.canonicalMerges),
    ...Object.keys(audit.excludedNonResearch),
    ...Object.keys(audit.excludedOutOfScope),
  ]) {
    assert.equal(paperById.has(id), false, `${id} should not remain in the canonical corpus`);
  }
  for (const [id, direction] of Object.entries(audit.directionOverrides)) {
    assert.equal(paperById.get(id)?.direction, direction, `${id} should be in ${direction}`);
  }
  for (const paper of papers) {
    assert.equal(validDirections.has(paper.direction), true, `${paper.id} has an invalid direction`);
    const bridgeLanes = String(paper.bridge_lanes || "").split("|").filter(Boolean);
    if (bridgeLanes.length) assert.equal(bridgeLanes.includes(paper.direction), true, `${paper.id} bridge lanes omit its primary lane`);
    for (const parentId of String(paper.parent_id || "").split("|").filter(Boolean)) {
      assert.equal(paperById.has(parentId), true, `${paper.id} references missing parent ${parentId}`);
      assert.ok(Number(paperById.get(parentId).year) <= Number(paper.year), `${paper.id} has future parent ${parentId}`);
    }
  }
  const dois = papers.map((paper) => normalizeDoi(paper.doi)).filter(Boolean);
  assert.equal(new Set(dois).size, dois.length, "canonical corpus must not contain duplicate DOIs");
  assert.equal(paperById.get("L026").authors, "Shigang Yue, F. Claire Rind");
  assert.equal(paperById.has("L033"), false, "L033 is not the paper named by its attached source and has no member evidence");
  assert.equal(paperById.has("L094"), false, "L094 is a homonym-contaminated record and must be excluded");
  assert.equal(
    paperById.get("L040").authors,
    "Cinly Ooi, Edward T. Bullmore, Alle-Meije Wink, Levent Sendur, Anna Barnes, Sophie Achard, John Aspden, Sanja Abbott, Shigang Yue, Manfred Kitzbichler, David Meunier, Voichita Maxim, Raymond Salvador, Julian Henty, Roger Tait, Naresh Subramaniam, John Suckling",
  );
  assert.equal(normalizeDoi(paperById.get("L102").doi), "10.1504/ijdmmm.2014.063197");
  assert.deepEqual(Object.fromEntries(["L009", "L143", "L161", "L162", "L204", "L261"].map((id) => [id, normalizeDoi(paperById.get(id).doi)])), {
    L009: "10.1109/robot.2002.1013602",
    L143: "10.5244/c.30.6",
    L161: "10.24385/lincoln.24325909.v1",
    L162: "10.1109/iros.2017.8206254",
    L204: "10.1109/robio.2018.8665074",
    L261: "10.1109/icarm49381.2020.9195311",
  });
  assert.equal(paperById.get("L180").direction, "vision-imaging");
  assert.equal(paperById.get("L180").bridge_lanes, "vision-imaging|life-neuro");
  assert.equal(paperById.get("L180").type, "application");
  assert.equal(paperById.get("L193").direction, "life-neuro");
  assert.equal(paperById.get("L193").bridge_lanes, "bio-robotics|life-neuro");
  for (const id of ["L087", "L210", "L240", "L340", "L369"]) {
    assert.equal(paperById.get(id).type, "theory", `${id} is a survey or conceptual review`);
  }
  assert.equal(paperById.get("L375").type, "algorithm");
  assert.equal(paperById.get("L071").year, "2010");
  assert.equal(paperById.get("L030").year, "2009");
  assert.equal(paperById.get("L031").year, "2009");
  assert.equal(paperById.get("L031").parent_id, "L030");
  assert.equal(paperById.get("L375").authors, "Shihong Huang, Dalin Ma, Jiayang Wu, Caihou Lin, Jinhui Liu, Cheng Hu");
  assert.deepEqual(Object.fromEntries(["L040", "L118", "L161", "L204", "L260", "L267", "L313"].map((id) => [id, paperById.get(id).journal])), {
    L040: "Frontiers in Neuroinformatics",
    L118: "2014 36th Annual International Conference of the IEEE Engineering in Medicine and Biology Society (EMBC)",
    L161: "University of Lincoln (doctoral thesis)",
    L204: "2018 IEEE International Conference on Robotics and Biomimetics (ROBIO)",
    L260: "Biomimetic and Biohybrid Systems (Living Machines 2020)",
    L267: "Brain Informatics (BI 2020)",
    L313: "Artificial Neural Networks and Machine Learning – ICANN 2022",
  });
  assert.equal(paperById.get("L210").authors, "Qinbing Fu, Cheng Hu, Pengcheng Liu, Shigang Yue");
  assert.equal(paperById.get("L210").doi, "");
});

test("corpus audit reports exclusion categories without overwriting their counts", async () => {
  const audit = JSON.parse(await readFile(new URL("../data/life-science/corpus-audit.json", import.meta.url), "utf8"));
  assert.equal(audit.originalRecordCount, 403);
  assert.equal(audit.canonicalPapers, 385);
  assert.equal(audit.inputPapersBeforeThisRun, 385);
  assert.equal(audit.removedFromOriginal, 18);
  assert.equal(audit.excludedNonResearchCount, 5);
  assert.equal(audit.excludedOutOfScopeCount, 2);
  assert.equal(Object.keys(audit.excludedNonResearch).length, 5);
  assert.equal(Object.keys(audit.excludedOutOfScope).length, 2);
});

test("published OpenAlex metadata is one-to-one with the canonical corpus and title-compatible", async () => {
  const papers = parseCSV(await readFile(new URL("../data/life-science/papers.csv", import.meta.url), "utf8"));
  const metadata = JSON.parse(await readFile(new URL("../data/life-science/source-metadata.json", import.meta.url), "utf8"));
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  assert.deepEqual(Object.keys(metadata.papers).sort(), [...paperById.keys()].sort());
  const openAlexIds = [];
  for (const [id, record] of Object.entries(metadata.papers)) {
    if (!["matched", "curated"].includes(record.status)) continue;
    assert.notEqual(record.metadata?.doi, "null", `${id} metadata must not publish a literal null DOI`);
    assert.equal(metadataTitleMatches(paperById.get(id).title, record.metadata.title), true, `${id} metadata title mismatch`);
    if (record.metadata.openAlexId) openAlexIds.push(record.metadata.openAlexId);
  }
  assert.equal(new Set(openAlexIds).size, openAlexIds.length, "canonical papers must not share an OpenAlex work ID");
});

test("typed lineage keeps only evidenced, chronological, confident relations", () => {
  const papers = [
    { id: "L1", year: 2020 },
    { id: "L2", year: 2022 },
    { id: "L3", year: 2024 },
  ];
  const insights = {
    L2: { relations: [
      { source_id: "L1", type: "method-extension", evidence: "在 L1 方法上加入新的约束项并重新证明收敛", confidence: 0.9 },
      { source_id: "L3", type: "thematic-series", evidence: "未来论文不能作为前序证据", confidence: 0.9 },
      { source_id: "L1", type: "thematic-series", evidence: "证据太短", confidence: 0.4 },
    ] },
  };
  const result = collectTypedRelations(insights, papers);
  assert.deepEqual(result.relations, [{
    source: "L1",
    target: "L2",
    type: "method-extension",
    evidence: "在 L1 方法上加入新的约束项并重新证明收敛",
    confidence: 0.9,
  }]);
  assert.equal(result.rejected.length, 2);
});

test("typed lineage applies curated rejections, type corrections and cycle prevention", () => {
  const papers = [
    { id: "L1", year: 2020 },
    { id: "L2", year: 2020 },
    { id: "L3", year: 2022 },
  ];
  const insights = {
    L1: { relations: [
      { source_id: "L2", type: "method-inheritance", evidence: "L1 明确基于 L2 的前期系统继续开发", confidence: 0.95 },
    ] },
    L2: { relations: [
      { source_id: "L1", type: "thematic-series", evidence: "L2 明确基于 L1 的前期系统继续开发", confidence: 0.95 },
    ] },
    L3: { relations: [
      { source_id: "L1", type: "thematic-series", evidence: "正文明确整合 L1 作为系统核心子模块", confidence: 0.9 },
      { source_id: "L2", type: "thematic-series", evidence: "仅在背景与参考文献列表中列举 L2", confidence: 0.9 },
    ] },
  };
  const result = collectTypedRelations(insights, papers, {
    denyEdges: ["L2->L1"],
    allowThematicEdges: ["L1->L3"],
    typeOverrides: { "L1->L3": "method-inheritance" },
    addRelations: [{
      source: "L2",
      target: "L3",
      type: "application-transfer",
      evidence: "人工全文审计确认 L3 直接采用 L2 的系统",
      confidence: 1,
    }],
  });

  assert.deepEqual(result.relations.map(({ source, target, type }) => ({ source, target, type })), [
    { source: "L1", target: "L2", type: "thematic-series" },
    { source: "L1", target: "L3", type: "method-inheritance" },
    { source: "L2", target: "L3", type: "application-transfer" },
  ]);
  assert.deepEqual(result.rejected.map(({ source, target, reason }) => ({ source, target, reason })), [
    { source: "L2", target: "L1", reason: "curated rejection" },
    { source: "L2", target: "L3", reason: "weak thematic evidence" },
  ]);
});

test("typed lineage rejects the second edge that would close a directed cycle", () => {
  const papers = [{ id: "L1", year: 2020 }, { id: "L2", year: 2020 }];
  const result = collectTypedRelations({
    L1: { relations: [{ source_id: "L2", type: "method-extension", evidence: "L1 明确扩展 L2 的方法", confidence: 0.9 }] },
    L2: { relations: [{ source_id: "L1", type: "method-extension", evidence: "L2 明确扩展 L1 的方法", confidence: 0.9 }] },
  }, papers);

  assert.deepEqual(result.relations.map(({ source, target }) => ({ source, target })), [{ source: "L2", target: "L1" }]);
  assert.deepEqual(result.rejected.map(({ source, target, reason }) => ({ source, target, reason })), [
    { source: "L1", target: "L2", reason: "cyclic lineage" },
  ]);
});

test("relation curation records the final audited lineage decisions and is consumed by assembly", async () => {
  const curation = JSON.parse(await readFile(new URL("../data/life-science/relation-curation.json", import.meta.url), "utf8"));
  const assembly = await readFile(new URL("../scripts/life-science/assemble-results.mjs", import.meta.url), "utf8");

  assert.ok(curation.denyEdges.includes("L123->L124"));
  assert.ok(curation.denyEdges.includes("L162->L289"));
  assert.equal(curation.denyEdges.includes("L240->L289"), false);
  assert.ok(curation.allowThematicEdges.includes("L124->L123"));
  assert.equal(curation.typeOverrides["L240->L289"], "method-inheritance");
  assert.deepEqual(curation.addRelations.map(({ source, target, type }) => ({ source, target, type })), [
    { source: "L205", target: "L289", type: "method-inheritance" },
    { source: "L213", target: "L347", type: "empirical-comparison" },
  ]);
  assert.match(assembly, /relation-curation\.json/);
  assert.match(assembly, /collectTypedRelations\(insights, papers, relationCuration\)/);
  assert.match(assembly, /--published-insights/);
  assert.match(assembly, /paper-insights\.json/);
});

test("relation assembly can reuse the last published complete insights without resuming AI generation", async () => {
  const assembly = await readFile(new URL("../scripts/life-science/assemble-results.mjs", import.meta.url), "utf8");
  assert.match(assembly, /--published-insights/);
  assert.match(assembly, /paper-insights\.json/);
});

test("published typed lineage applies every curated decision and remains acyclic", async () => {
  const [payload, curation] = await Promise.all([
    readFile(new URL("../data/life-science/relations.json", import.meta.url), "utf8").then(JSON.parse),
    readFile(new URL("../data/life-science/relation-curation.json", import.meta.url), "utf8").then(JSON.parse),
  ]);
  const relations = payload.relations;
  const relationByEdge = new Map(relations.map((relation) => [`${relation.source}->${relation.target}`, relation]));

  assert.deepEqual(curation.denyEdges.filter((edge) => relationByEdge.has(edge)), []);
  for (const [edge, type] of Object.entries(curation.typeOverrides)) {
    assert.equal(relationByEdge.get(edge)?.type, type, `${edge} must use the audited type`);
  }
  for (const addition of curation.addRelations) {
    assert.equal(relationByEdge.get(`${addition.source}->${addition.target}`)?.type, addition.type);
  }

  const outgoing = new Map();
  for (const relation of relations) {
    if (!outgoing.has(relation.source)) outgoing.set(relation.source, []);
    outgoing.get(relation.source).push(relation.target);
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    assert.equal(visiting.has(id), false, `cycle reaches ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const target of outgoing.get(id) || []) visit(target);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of outgoing.keys()) visit(id);
});

test("CSV serialization preserves commas, quotes and Chinese text", () => {
  assert.equal(
    serializeCSVRows([{ id: "L1", title: "A, B", summary: "他说\"创新\"" }], ["id", "title", "summary"]),
    '"id","title","summary"\n"L1","A, B","他说""创新"""\n',
  );
});

test("relation evidence extracts a bounded paragraph around DOI or title mentions", () => {
  const markdown = [
    "# Introduction",
    "A generic opening paragraph.",
    "",
    "We extend the proximal framework of Earlier Work by adding a variable metric and a new convergence proof [12].",
    "The construction is used throughout the paper.",
    "",
    "# References",
    "[12] Earlier Work. https://doi.org/10.1000/example",
  ].join("\n");
  const context = extractMentionContext(markdown, {
    title: "Earlier Work",
    doi: "10.1000/example",
  });
  assert.match(context, /extend the proximal framework/);
  assert.doesNotMatch(context, /generic opening/);
  assert.ok(context.length < 500);
  assert.equal(extractMentionContext("No mention here", { title: "Earlier Work" }), "");
});

test("relation evidence follows a numbered reference back to narrative comparison", () => {
  const markdown = [
    "# Related work",
    "Unlike the fixed-step construction in [12], our method learns an adaptive metric from the data.",
    "",
    "# References",
    "[12] Earlier Work, Journal, 2020. doi:10.1000/example",
  ].join("\n");
  const context = extractMentionContext(markdown, { title: "Earlier Work", doi: "10.1000/example" });
  assert.match(context, /Unlike the fixed-step construction/);
  assert.doesNotMatch(context, /^\[12\] Earlier Work/);
});

test("bibliographic enrichment expands authors without silently changing title or year", () => {
  const paper = { id: "L1", year: "2024", title: "Canonical title", authors: "彭济根" };
  const record = { status: "matched", matchMode: "doi", metadata: {
    title: "Canonical Title",
    year: 2023,
    authors: ["Jigen Peng", "Chao Yuan"],
  } };
  assert.deepEqual(mergeBibliographicMetadata(paper, record), {
    id: "L1",
    year: "2024",
    title: "Canonical title",
    authors: "Jigen Peng, Chao Yuan",
  });
  assert.deepEqual(mergeBibliographicMetadata(paper, { status: "not-found" }), paper);
  assert.deepEqual(mergeBibliographicMetadata(paper, {
    status: "curated",
    matchMode: "official-publisher",
    metadata: { title: "Canonical title", authors: ["Verified Author"] },
  }), { ...paper, authors: "Verified Author" });
  assert.deepEqual(mergeBibliographicMetadata(paper, {
    status: "matched",
    matchMode: "doi",
    metadata: { title: "A completely unrelated work", authors: ["Wrong Author"] },
  }), paper);
  assert.deepEqual(mergeBibliographicMetadata({
    ...paper,
    authors: "Author One, Author Two, Shigang Yue",
  }, {
    status: "matched",
    matchMode: "doi",
    metadata: { title: "Canonical title", authors: ["Author One"] },
  }), {
    ...paper,
    authors: "Author One, Author Two, Shigang Yue",
  });
  assert.deepEqual(mergeBibliographicMetadata(paper, {
    status: "matched",
    matchMode: "doi",
    metadata: { title: "Canonical title", authors: ["Provider Typo"] },
  }, { authors: "Official Author" }), { ...paper, authors: "Official Author" });
});

test("center member derivation recognizes all participating center authors", () => {
  assert.deepEqual(
    deriveCenterMembers("Jigen Peng, Chao Yuan, Haiyang Li, External Author", ""),
    ["彭济根", "袁超", "李海洋"],
  );
  assert.deepEqual(deriveCenterMembers("External Author", "唐玉超"), ["唐玉超"]);
});

test("lane graph separates citation, coauthorship and evidence-backed method flow", () => {
  const directions = [
    { id: "a", label: "A", color: "#111" },
    { id: "b", label: "B", color: "#222" },
  ];
  const papers = [
    { id: "P1", direction: "a", authors: "Author X" },
    { id: "P2", direction: "b", authors: "Author X, Author Y", bridge_lanes: "a|b" },
    { id: "P3", direction: "b", authors: "Author X" },
  ];
  const graph = buildLaneRelationGraph({
    directions,
    papers,
    citations: { P2: ["P1"] },
    relations: [
      { source: "P1", target: "P2", type: "application-transfer" },
      { source: "P3", target: "P1", type: "thematic-series" },
      { source: "P3", target: "P1", type: "empirical-comparison" },
    ],
  });
  assert.deepEqual(graph.nodes, [
    { id: "a", label: "A", color: "#111", papers: 1, methodSupply: 1 },
    { id: "b", label: "B", color: "#222", papers: 2, methodSupply: 0 },
  ]);
  assert.deepEqual(graph.edges, [{ source: "a", target: "b", citations: 1, coauthored: 1, methodFlow: "a" }]);
});

test("paper abstract extraction supports MinerU heading variants", () => {
  const markdown = "# Abstract\nThis paper proposes a robust method.\nIt converges globally.\n\n# 1 Introduction\nBackground.";
  assert.equal(extractPaperAbstract(markdown), "This paper proposes a robust method. It converges globally.");
  assert.equal(extractPaperAbstract("# Introduction\nNo abstract."), "");
});

test("paper abstract extraction supports inline colon and IEEE dash forms", () => {
  assert.equal(
    extractPaperAbstract("# Paper title\nAuthors\nAbstract: A compact colon-form abstract.\n\n1. Introduction\nBackground."),
    "A compact colon-form abstract.",
  );
  assert.equal(
    extractPaperAbstract("# Paper title\nAbstract—An IEEE-style abstract with a result.\n\nIndex Terms—Vision, robotics\n\nI. INTRODUCTION"),
    "An IEEE-style abstract with a result.",
  );
  assert.equal(
    extractPaperAbstract("# Paper title\n## a b s t r a c t\nA spaced-heading abstract.\n\n## 1. Introduction"),
    "A spaced-heading abstract.",
  );
  assert.equal(extractPaperAbstract("# Paper title\n## Abstract\n## 1 INTRODUCTION\nBody."), "");
});

test("best abstract selection prefers source text and keeps provenance", () => {
  assert.deepEqual(selectBestAbstract({
    sourceText: "Abstract: Full text evidence.\n\n1. Introduction",
    sourceMode: "open-access-fulltext",
    openAlexAbstract: "OpenAlex fallback.",
    crossrefAbstract: "Crossref fallback.",
    semanticAbstract: "Semantic fallback.",
  }), {
    text: "Full text evidence.",
    sourceMode: "open-access-fulltext",
    provider: "开放获取全文",
  });
  assert.deepEqual(selectBestAbstract({
    sourceText: "No explicit abstract section.",
    openAlexAbstract: "OpenAlex fallback.",
    crossrefAbstract: "Crossref fallback.",
    semanticAbstract: "Semantic fallback.",
  }), {
    text: "OpenAlex fallback.",
    sourceMode: "abstract",
    provider: "OpenAlex",
  });
  assert.deepEqual(selectBestAbstract({}), { text: "", sourceMode: "bibliographic-metadata", provider: "" });
});

test("abstract selection rejects two-column text contaminated by an inline introduction", () => {
  const selected = selectBestAbstract({
    sourceText: "# Paper\nAbstract—A partial sentence I. I NTRODUCTION is mixed into the abstract by column order.",
    sourceMode: "open-access-fulltext",
    openAlexAbstract: "A clean provider abstract.",
  });

  assert.equal(selected.text, "A clean provider abstract.");
  assert.equal(selected.provider, "OpenAlex");
  assert.equal(selected.sourceMode, "abstract");
});

test("Antigravity enrichment uses the requested Gemini 3.1 Pro model", () => {
  assert.equal(ANTIGRAVITY_MODEL, "gemini-3.1-pro-high");
});

test("Antigravity cache is bound to the exact prompt evidence and model", () => {
  const fingerprint = antigravityInputFingerprint("paper title\nfull evidence");
  assert.equal(fingerprint.length, 64);
  assert.equal(antigravityInputFingerprint("paper title\nfull evidence"), fingerprint);
  assert.notEqual(antigravityInputFingerprint("paper title\nchanged evidence"), fingerprint);
  assert.equal(cachedAntigravityInsightMatches({ generated_by: ANTIGRAVITY_MODEL, input_fingerprint: fingerprint }, fingerprint), true);
  assert.equal(cachedAntigravityInsightMatches({ generated_by: ANTIGRAVITY_MODEL, input_fingerprint: "stale" }, fingerprint), false);
  assert.equal(cachedAntigravityInsightMatches({ generated_by: "another-model", input_fingerprint: fingerprint }, fingerprint), false);
});

test("Antigravity assembly ignores orphan caches and rejects stale canonical results", () => {
  const paperIds = new Set(["L001"]);
  const current = {
    id: "L001",
    generated_by: ANTIGRAVITY_MODEL,
    input_fingerprint: "a".repeat(64),
  };
  assert.equal(classifyAntigravityResult(current, { paperIds, model: ANTIGRAVITY_MODEL }), "current");
  assert.equal(classifyAntigravityResult({ ...current, id: "L999" }, { paperIds, model: ANTIGRAVITY_MODEL }), "orphan");
  assert.equal(classifyAntigravityResult({ ...current, generated_by: "old-model" }, { paperIds, model: ANTIGRAVITY_MODEL }), "stale");
  assert.equal(classifyAntigravityResult({ ...current, input_fingerprint: "" }, { paperIds, model: ANTIGRAVITY_MODEL }), "stale");
});

test("paper evidence compaction preserves the beginning and conclusion within the Windows CLI limit", () => {
  const markdown = [
    "# Abstract",
    "This paper introduces the key method.",
    "# 1 Introduction",
    "Prior work and motivation.",
    "x".repeat(30_000),
    "# Conclusion",
    "The final contribution and limitation are stated here.",
  ].join("\n");
  const compact = compactPaperEvidence(markdown, 8_000);
  assert.ok(compact.length <= 8_000);
  assert.match(compact, /key method/);
  assert.match(compact, /final contribution and limitation/);
  assert.match(compact, /evidence omitted/i);
  assert.doesNotMatch(compactPaperEvidence("before\0after", 100), /\0/);
});

test("Antigravity insight validation enforces the expected paper and required innovation fields", () => {
  const valid = {
    id: "L001",
    title_zh: "中文标题",
    source_mode: "abstract",
    overview: {
      one_sentence_contribution: "贡献",
      research_problem: "问题",
      core_method: "方法",
      main_findings: ["发现"],
      theoretical_guarantee: "保证",
      experiments_or_examples: "实验",
      limitations: "局限",
    },
    innovation: {
      classification: "增量改进",
      score: 3,
      verdict: "判断",
      inherited_foundations: [],
      incremental_advances: ["增量"],
      core_innovations: [],
      implementation_or_experimental_changes: [],
      comparison_basis: ["L000"],
      evidence_boundary: "仅依据摘要",
      confidence: 0.7,
    },
    lineage_position: "谱系位置",
    keywords: ["关键词"],
    relations: [],
  };
  assert.equal(validateAntigravityInsight(valid, "L001"), valid);
  assert.throws(() => validateAntigravityInsight({ ...valid, id: "L999" }, "L001"), /expected L001/i);
  assert.throws(() => validateAntigravityInsight({ ...valid, innovation: {} }, "L001"), /innovation/i);
});

test("Antigravity insight sanitization removes relations unsupported by the supplied evidence set", () => {
  const relations = [
    { source_id: "L001", type: "method-extension", evidence: "正文明确说明扩展了 L001 的方法", confidence: 0.9 },
    { source_id: "L999", type: "method-extension", evidence: "候选集中不存在", confidence: 0.9 },
  ];
  assert.deepEqual(
    sanitizeAntigravityInsight({ source_mode: "abstract", relations }, { sourceMode: "abstract", candidateIds: ["L001"] }).relations,
    [relations[0]],
  );
  assert.deepEqual(
    sanitizeAntigravityInsight({ source_mode: "metadata-only", relations }, { sourceMode: "metadata-only", candidateIds: ["L001"] }).relations,
    [],
  );
});

test("Antigravity metadata-only prompts never reuse previously generated summaries or keywords as evidence", async () => {
  const antigravity = await import("../scripts/life-science/antigravity-enrich.mjs");
  assert.equal(typeof antigravity.sourceTextForPaper, "function");
  assert.equal(typeof antigravity.comparisonMetadataText, "function");

  const paper = {
    id: "L047",
    title: "Canonical title",
    authors: "Verified authors",
    journal: "Verified venue",
    direction: "life-neuro",
    summary: "MODEL_GENERATED_SUMMARY_MUST_NOT_BE_EVIDENCE",
    keywords: "MODEL_GENERATED_KEYWORDS_MUST_NOT_BE_EVIDENCE",
  };
  const emptyIndex = { papers: {} };
  const source = await antigravity.sourceTextForPaper(paper, {}, emptyIndex, emptyIndex, emptyIndex);
  const comparison = antigravity.comparisonMetadataText(
    paper.id,
    new Map([[paper.id, paper]]),
    emptyIndex,
    emptyIndex,
    emptyIndex,
    new Map([[paper.direction, { label: "神经生命" }]]),
  );

  assert.equal(source.mode, "metadata-only");
  assert.match(source.text, /Canonical title/);
  assert.doesNotMatch(source.text, /MODEL_GENERATED_(?:SUMMARY|KEYWORDS)/);
  assert.doesNotMatch(comparison, /MODEL_GENERATED_(?:SUMMARY|KEYWORDS)/);
  assert.match(comparison, /无可用摘要/);
});
