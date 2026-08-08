import path from "node:path";

const RELATION_TYPES = {
  "method-inheritance": "方法继承",
  "method-extension": "方法扩展",
  "model-extension": "模型扩展",
  "application-transfer": "应用迁移",
  "empirical-comparison": "实验比较",
  "thematic-series": "同主题延续",
};

const CENTER_MEMBER_ALIASES = [
  ["彭济根", ["jigen peng", "peng jigen", "彭济根"]],
  ["袁超", ["chao yuan", "yuan chao", "袁超"]],
  ["张林", ["lin zhang", "zhang lin", "张林"]],
  ["孙学龙", ["xuelong sun", "sun xuelong", "孙学龙"]],
  ["周长胜", ["changsheng zhou", "zhou changsheng", "周长胜"]],
  ["王鸿鑫", ["hongxin wang", "wang hongxin", "王鸿鑫"]],
  ["胡诚", ["cheng hu", "hu cheng", "胡诚"]],
  ["傅沁冰", ["qinbing fu", "fu qinbing", "傅沁冰"]],
  ["贺慧敏", ["huimin he", "he huimin", "贺慧敏"]],
  ["唐玉超", ["yuchao tang", "tang yuchao", "yu-chao tang", "唐玉超"]],
  ["岳士岗", ["shigang yue", "yue shigang", "士岗岳", "岳士岗"]],
  ["李海洋", ["haiyang li", "li haiyang", "李海洋"]],
];

export function normalizeTitle(value = "") {
  return String(value)
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[‐‑‒–—―−]/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
}

export function titleFromSourcePdf(sourcePdf = "") {
  const filename = path.basename(String(sourcePdf)).replace(/\.pdf$/iu, "");
  const parts = filename.split("_");
  return parts.length >= 3 ? parts.slice(2).join("_").trim() : filename.trim();
}

export function centerMemberFromFolder(folder = "") {
  return String(folder).replace(/^\d+_/u, "").trim();
}

export function deriveCenterMembers(authors = "", fallback = "") {
  const authorNames = String(authors).normalize("NFKC").toLocaleLowerCase("en")
    .split(/[,;，；|]/u).map((name) => name.trim()).filter(Boolean);
  const found = CENTER_MEMBER_ALIASES
    .filter(([, aliases]) => aliases.some((alias) => authorNames.includes(alias)))
    .map(([name]) => name);
  if (found.length) return found;
  return String(fallback).split(/[|,，、]/u).map((name) => name.trim()).filter(Boolean);
}

export function reconstructOpenAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const position of positions || []) words[position] = word;
  }
  return words.filter((word) => word !== undefined).join(" ");
}

export function normalizeDoi(value = "") {
  if (value == null) return "";
  const normalized = String(value)
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//iu, "")
    .replace(/^doi:\s*/iu, "")
    .toLocaleLowerCase("en");
  return new Set(["", "null", "undefined", "none", "n/a", "na", "-"]).has(normalized) ? "" : normalized;
}

export function metadataProviderLabel(record, fallbackProvider = "OpenAlex") {
  if (record?.status !== "curated") return fallbackProvider;
  return ({
    "official-publisher": "权威出版商校订",
    "author-public-extended-abstract": "作者公开资料校订",
    "verified-local-fulltext": "本地全文校订",
  })[record.matchMode] || "权威资料校订";
}

export function metadataCacheNeedsRefresh(record, paper = {}) {
  if (!record) return true;
  if (record.status === "error") return true;
  if (new Set(["matched", "curated"]).has(record.status)) return false;
  const canonicalDoi = normalizeDoi(paper.doi);
  return Boolean(canonicalDoi && normalizeDoi(record.queryDoi) !== canonicalDoi);
}

export function stripJatsMarkup(value = "") {
  return String(value)
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&#39;/giu, "'")
    .replace(/&quot;/giu, '"')
    .replace(/\s+/gu, " ")
    .trim();
}

export function metadataTitleMatches(canonicalTitle = "", candidateTitle = "") {
  const canonical = normalizeTitle(stripJatsMarkup(canonicalTitle));
  const candidate = normalizeTitle(stripJatsMarkup(candidateTitle));
  if (!canonical || !candidate) return false;
  if (canonical === candidate) return true;
  if (canonical.length >= 20 && candidate.length >= 20 && (canonical.includes(candidate) || candidate.includes(canonical))) {
    return true;
  }
  const canonicalTokens = new Set(canonical.split(" ").filter((token) => token.length > 1));
  const candidateTokens = new Set(candidate.split(" ").filter((token) => token.length > 1));
  if (!canonicalTokens.size || !candidateTokens.size) return false;
  const overlap = [...canonicalTokens].filter((token) => candidateTokens.has(token)).length;
  const containment = overlap / Math.min(canonicalTokens.size, candidateTokens.size);
  const dice = (2 * overlap) / (canonicalTokens.size + candidateTokens.size);
  return containment >= 0.9 && dice >= 0.82;
}

export function abstractFromCompatibleMetadata(paper, record) {
  if (!record?.metadata?.abstract || !metadataTitleMatches(paper?.title, record.metadata?.title)) return "";
  return String(record.metadata.abstract).trim();
}

export function classifyAntigravityResult(result, { paperIds, model }) {
  if (!result?.id || !paperIds?.has(result.id)) return "orphan";
  if (result.generated_by !== model || !/^[a-f0-9]{64}$/u.test(String(result.input_fingerprint || ""))) return "stale";
  return "current";
}

export function isPdfPayload(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value || []);
  return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
}

function openAlexShortId(value = "") {
  return String(value).replace(/^https:\/\/openalex\.org\//iu, "");
}

export function metadataFromOpenAlex(work = {}) {
  return {
    openAlexId: openAlexShortId(work.id),
    doi: normalizeDoi(work.doi),
    title: work.display_name || "",
    year: work.publication_year || null,
    abstract: reconstructOpenAlexAbstract(work.abstract_inverted_index),
    topics: (work.topics || []).filter((topic) => (topic.score ?? 1) >= 0.3).map((topic) => topic.display_name),
    authors: [...new Set((work.authorships || []).map((authorship) => authorship.author?.display_name).filter(Boolean))],
    institutions: [...new Set((work.authorships || []).flatMap((authorship) => (
      authorship.institutions || []
    )).map((institution) => institution.display_name).filter(Boolean))],
    referencedWorks: (work.referenced_works || []).map(openAlexShortId),
    citedByCount: work.cited_by_count || 0,
    landingPage: work.primary_location?.landing_page_url || "",
    openAccessUrl: work.best_oa_location?.landing_page_url || "",
    pdfUrl: work.best_oa_location?.pdf_url || "",
  };
}

export function matchLocalSources(papers, records) {
  const recordsByTitle = new Map();
  for (const record of records) {
    const title = titleFromSourcePdf(record.source_pdf);
    const key = normalizeTitle(title);
    if (!key || recordsByTitle.has(key)) continue;
    recordsByTitle.set(key, { record, title });
  }

  const matches = {};
  const usedTitles = new Set();
  const unmatchedPaperIds = [];
  for (const paper of papers) {
    const key = normalizeTitle(paper.title);
    const candidate = recordsByTitle.get(key);
    if (!candidate) {
      unmatchedPaperIds.push(paper.id);
      continue;
    }
    usedTitles.add(key);
    matches[paper.id] = {
      member: centerMemberFromFolder(candidate.record.member),
      relevance: candidate.record.level,
      pdf: candidate.record.source_pdf,
      markdown: candidate.record.markdown,
    };
  }

  const unusedRecordTitles = [...recordsByTitle.entries()]
    .filter(([key]) => !usedTitles.has(key))
    .map(([, value]) => value.title)
    .sort((a, b) => a.localeCompare(b, "en"));
  return { matches, unmatchedPaperIds, unusedRecordTitles };
}

export function applySourceIntegrityOverrides(matchResult = {}, overrides = {}, records = []) {
  const matches = { ...(matchResult.matches || {}) };
  const unmatchedPaperIds = new Set(matchResult.unmatchedPaperIds || []);
  const unusedRecordTitles = new Set(matchResult.unusedRecordTitles || []);
  const excludedPaperIds = [];
  for (const id of Object.keys(overrides.exclusions || {}).sort()) {
    const source = matches[id];
    if (!source) continue;
    delete matches[id];
    unmatchedPaperIds.add(id);
    unusedRecordTitles.add(titleFromSourcePdf(source.pdf));
    excludedPaperIds.push(id);
  }
  const reassignedPaperIds = [];
  for (const [id, rule] of Object.entries(overrides.reassignments || {}).sort(([left], [right]) => left.localeCompare(right))) {
    const sourceKey = normalizeTitle(rule.sourceTitle);
    const record = (records || []).find((candidate) => normalizeTitle(titleFromSourcePdf(candidate.source_pdf)) === sourceKey);
    if (!record) throw new Error(`Source integrity reassignment ${id} could not find: ${rule.sourceTitle}`);
    matches[id] = {
      member: centerMemberFromFolder(record.member),
      relevance: record.level,
      pdf: record.source_pdf,
      markdown: record.markdown,
    };
    unmatchedPaperIds.delete(id);
    unusedRecordTitles.delete(titleFromSourcePdf(record.source_pdf));
    reassignedPaperIds.push(id);
  }
  return {
    matches,
    unmatchedPaperIds: [...unmatchedPaperIds].sort(),
    unusedRecordTitles: [...unusedRecordTitles].sort((a, b) => a.localeCompare(b, "en")),
    excludedPaperIds,
    reassignedPaperIds,
  };
}

export function classifyRelation({ cited = false, evidence = "", mechanism = "" } = {}) {
  if (!mechanism) return { type: "citation", label: "引用", showOnTimeline: false };
  if (!RELATION_TYPES[mechanism]) throw new Error(`Unknown relation mechanism: ${mechanism}`);
  if (!String(evidence).trim()) throw new Error(`${mechanism} requires evidence`);
  return { type: mechanism, label: RELATION_TYPES[mechanism], showOnTimeline: true };
}

export function buildCitationEdges(metadataByPaperId, papers = []) {
  const canonicalTitleById = new Map((papers || []).map((paper) => [paper.id, paper.title]));
  const isUsable = (paperId, record) => (
    record?.status === "matched"
    && record.metadata?.openAlexId
    && (!canonicalTitleById.size || metadataTitleMatches(canonicalTitleById.get(paperId), record.metadata?.title))
  );
  const paperIdByOpenAlexId = new Map();
  for (const [paperId, record] of Object.entries(metadataByPaperId || {})) {
    if (isUsable(paperId, record)) {
      paperIdByOpenAlexId.set(record.metadata.openAlexId, paperId);
    }
  }
  const edges = [];
  for (const [target, record] of Object.entries(metadataByPaperId || {})) {
    if (!isUsable(target, record)) continue;
    for (const referencedWork of record.metadata?.referencedWorks || []) {
      const source = paperIdByOpenAlexId.get(referencedWork);
      if (source && source !== target) edges.push({ source, target });
    }
  }
  return edges.sort((a, b) => a.target.localeCompare(b.target) || a.source.localeCompare(b.source));
}

function thematicEvidenceIsWeak(evidence) {
  const text = String(evidence || "").toLocaleLowerCase("zh-CN");
  const weakMarker = /(?:参考文献列表|仅.{0,12}(?:引用|提及)|(?:背景|相关工作|代表工作|代表性文献|综述).{0,12}(?:列举|罗列|引用|提及|支撑|介绍)|(?:列举|罗列).{0,16}(?:背景|文献|工作)|reference(?:s| list)? only|listed as|background (?:work|reference)|review(?:ed)? as)/iu;
  if (!weakMarker.test(text)) return false;
  const substantiveMarker = /(?:our (?:previous|recent) (?:study|work)|build(?:s|ing)? (?:on|upon)|based on|extend(?:s|ed|ing)?|adopt(?:s|ed|ing)?|directly (?:uses?|integrates?)|serves? as (?:the )?(?:basis|foundation|prototype)|在.{0,18}基础上|基于|直接(?:采用|使用|整合|依赖)|扩展|沿用|继承|作为.{0,16}(?:技术基础|核心子模块|原型)|(?:局限|不足|空白).{0,40}(?:本文|本研究|目标论文))/iu;
  return !substantiveMarker.test(text);
}

function wouldCreateRelationCycle(relations, source, target) {
  const outgoing = new Map();
  for (const relation of relations) {
    if (!outgoing.has(relation.source)) outgoing.set(relation.source, []);
    outgoing.get(relation.source).push(relation.target);
  }
  const pending = [target];
  const visited = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (current === source) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    pending.push(...(outgoing.get(current) || []));
  }
  return false;
}

export function collectTypedRelations(insightsByPaperId, papers, curation = {}) {
  const paperById = new Map((papers || []).map((paper) => [paper.id, paper]));
  const deniedEdges = new Set(curation.denyEdges || []);
  const allowedThematicEdges = new Set(curation.allowThematicEdges || []);
  const typeOverrides = curation.typeOverrides || {};
  const relations = [];
  const rejected = [];
  const seen = new Set();
  for (const [target, insight] of Object.entries(insightsByPaperId || {})) {
    const targetPaper = paperById.get(target);
    for (const candidate of insight?.relations || []) {
      const source = candidate.source_id;
      const sourcePaper = paperById.get(source);
      const edge = `${source}->${target}`;
      const type = typeOverrides[edge] || candidate.type;
      let reason = "";
      if (deniedEdges.has(edge)) reason = "curated rejection";
      else if (!targetPaper || !sourcePaper || source === target) reason = "invalid endpoint";
      else if (!RELATION_TYPES[type]) reason = "invalid type";
      else if (Number(sourcePaper.year) > Number(targetPaper.year)) reason = "non-chronological";
      else if (String(candidate.evidence || "").trim().length < 12) reason = "insufficient evidence";
      else if (Number(candidate.confidence) < 0.65) reason = "low confidence";
      else if (type === "thematic-series" && !allowedThematicEdges.has(edge) && thematicEvidenceIsWeak(candidate.evidence)) reason = "weak thematic evidence";
      else if (wouldCreateRelationCycle(relations, source, target)) reason = "cyclic lineage";
      const key = `${source}->${target}:${type}`;
      if (!reason && seen.has(key)) reason = "duplicate";
      if (reason) {
        rejected.push({ source, target, ...candidate, type, reason });
        continue;
      }
      seen.add(key);
      relations.push({
        source,
        target,
        type,
        evidence: String(candidate.evidence).trim(),
        confidence: Number(candidate.confidence),
      });
    }
  }
  for (const addition of curation.addRelations || []) {
    const source = addition.source;
    const target = addition.target;
    const sourcePaper = paperById.get(source);
    const targetPaper = paperById.get(target);
    const type = addition.type;
    const key = `${source}->${target}:${type}`;
    let reason = "";
    if (!sourcePaper || !targetPaper || source === target) reason = "invalid endpoint";
    else if (!RELATION_TYPES[type]) reason = "invalid type";
    else if (Number(sourcePaper.year) > Number(targetPaper.year)) reason = "non-chronological";
    else if (String(addition.evidence || "").trim().length < 12) reason = "insufficient evidence";
    else if (Number(addition.confidence) < 0.65) reason = "low confidence";
    else if (wouldCreateRelationCycle(relations, source, target)) reason = "cyclic lineage";
    else if (seen.has(key)) reason = "duplicate";
    if (reason) {
      rejected.push({ ...addition, reason, curated: true });
      continue;
    }
    seen.add(key);
    relations.push({
      source,
      target,
      type,
      evidence: String(addition.evidence).trim(),
      confidence: Number(addition.confidence),
      curated: true,
    });
  }
  return { relations, rejected };
}

export function serializeCSVRows(rows, headers) {
  const escape = (value) => `"${String(value ?? "").replace(/"/gu, '""')}"`;
  return `${headers.map(escape).join(",")}\n${rows.map((row) => headers.map((header) => escape(row[header])).join(",")).join("\n")}\n`;
}

export function extractMentionContext(markdown, { title = "", doi = "" } = {}, maxLength = 460) {
  const normalizedTitle = String(title).trim().toLocaleLowerCase("en");
  const normalizedDoi = normalizeDoi(doi);
  if (!normalizedTitle && !normalizedDoi) return "";
  const paragraphs = String(markdown)
    .split(/\n\s*\n/gu)
    .map((paragraph) => paragraph.replace(/\s+/gu, " ").trim())
    .filter(Boolean);
  const candidates = paragraphs.filter((paragraph) => {
    const lower = paragraph.toLocaleLowerCase("en");
    return (normalizedDoi && normalizeDoi(lower).includes(normalizedDoi))
      || (normalizedTitle && lower.includes(normalizedTitle));
  });
  if (!candidates.length) return "";
  const markers = [...new Set(candidates.flatMap((paragraph) => (
    [...paragraph.matchAll(/\[(\d+)\]/gu)].map((match) => match[1])
  )))];
  const linkedNarrative = paragraphs.filter((paragraph) => (
    !candidates.includes(paragraph)
    && markers.some((marker) => paragraph.includes(`[${marker}]`))
    && !/^#{1,6}\s*references?\b/iu.test(paragraph)
  ));
  const scored = [...linkedNarrative, ...candidates].map((paragraph) => {
    const lower = paragraph.toLocaleLowerCase("en");
    let score = 0;
    if (linkedNarrative.includes(paragraph)) score += 12;
    if (/\b(extend|build on|based on|unlike|different from|improve|generalize|adopt|apply|compare|inspired by)\b/iu.test(lower)) score += 20;
    if (/^#{1,6}\s*references?\b/iu.test(paragraph) || /^\[?\d+\]?\s/iu.test(paragraph)) score -= 10;
    if (paragraph.length >= 60 && paragraph.length <= maxLength) score += 3;
    return { paragraph, score };
  }).sort((a, b) => b.score - a.score || a.paragraph.length - b.paragraph.length);
  const best = scored[0].paragraph;
  return best.length <= maxLength ? best : `${best.slice(0, maxLength - 1).trimEnd()}…`;
}

export function mergeBibliographicMetadata(paper, record, fieldOverride = {}) {
  const applyAuthorOverride = (candidate) => (
    fieldOverride.authors ? { ...candidate, authors: fieldOverride.authors } : candidate
  );
  if (
    !new Set(["matched", "curated"]).has(record?.status)
    || !metadataTitleMatches(paper?.title, record.metadata?.title)
    || !Array.isArray(record.metadata?.authors)
    || !record.metadata.authors.length
  ) {
    return applyAuthorOverride(paper);
  }
  const currentAuthors = String(paper?.authors || "").split(/[,;，；|]/u).map((name) => name.trim()).filter(Boolean);
  if (record.status === "matched" && currentAuthors.length > record.metadata.authors.length) return applyAuthorOverride(paper);
  return applyAuthorOverride({ ...paper, authors: record.metadata.authors.join(", ") });
}

export function buildLaneRelationGraph({ directions = [], papers = [], citations = {}, relations = [] } = {}) {
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  const directionOrder = new Map(directions.map((direction, index) => [direction.id, index]));
  const edgeMap = new Map();
  const canonicalLanes = (left, right) => (
    (directionOrder.get(left) ?? 0) <= (directionOrder.get(right) ?? 0) ? [left, right] : [right, left]
  );
  const edgeFor = (left, right) => {
    const [source, target] = canonicalLanes(left, right);
    const key = `${source}|${target}`;
    if (!edgeMap.has(key)) edgeMap.set(key, { source, target, citations: 0, coauthored: 0, flowCounts: new Map() });
    return edgeMap.get(key);
  };

  for (const [targetId, sourceIds] of Object.entries(citations || {})) {
    const targetPaper = paperById.get(targetId);
    for (const sourceId of sourceIds || []) {
      const sourcePaper = paperById.get(sourceId);
      if (sourcePaper && targetPaper && sourcePaper.direction !== targetPaper.direction) {
        edgeFor(sourcePaper.direction, targetPaper.direction).citations += 1;
      }
    }
  }

  for (const paper of papers) {
    const bridgeLanes = [...new Set(String(paper.bridge_lanes || "").split("|").map((lane) => lane.trim()).filter((lane) => directionOrder.has(lane)))];
    for (let left = 0; left < bridgeLanes.length; left += 1) {
      for (let right = left + 1; right < bridgeLanes.length; right += 1) {
        edgeFor(bridgeLanes[left], bridgeLanes[right]).coauthored += 1;
      }
    }
  }

  const methodSupplyPapers = new Map(directions.map((direction) => [direction.id, new Set()]));
  const methodSupplyTypes = new Set(["method-inheritance", "method-extension", "model-extension", "application-transfer"]);
  for (const relation of relations || []) {
    if (!methodSupplyTypes.has(relation.type)) continue;
    const sourcePaper = paperById.get(relation.source);
    const targetPaper = paperById.get(relation.target);
    if (!sourcePaper || !targetPaper || sourcePaper.direction === targetPaper.direction) continue;
    const edge = edgeFor(sourcePaper.direction, targetPaper.direction);
    edge.flowCounts.set(sourcePaper.direction, (edge.flowCounts.get(sourcePaper.direction) || 0) + 1);
    methodSupplyPapers.get(sourcePaper.direction)?.add(sourcePaper.id);
  }

  const nodes = directions.map((direction) => ({
    id: direction.id,
    label: direction.label,
    color: direction.color,
    papers: papers.filter((paper) => paper.direction === direction.id).length,
    methodSupply: methodSupplyPapers.get(direction.id)?.size || 0,
  }));
  const edges = [...edgeMap.values()].map((edge) => {
    const methodFlow = [...edge.flowCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return { source: edge.source, target: edge.target, citations: edge.citations, coauthored: edge.coauthored, methodFlow };
  }).sort((a, b) => b.citations - a.citations || b.coauthored - a.coauthored);
  return { nodes, edges };
}

export function extractPaperAbstract(markdown = "") {
  const text = String(markdown).replace(/\u0000/gu, " ").replace(/\r\n?/gu, "\n");
  const searchable = text.slice(0, 16000);
  const spacedHeadingMarker = /(?:^|\n)\s*#{1,4}\s*a\s*b\s*s\s*t\s*r\s*a\s*c\s*t\s*\n\s*/iu;
  const strictMarker = /(?:^|\n|\s)(?:#{1,4}\s*|\*\*)?Abstract(?:\*\*)?\s*(?:[:—–-]|\n)\s*/iu;
  let marker = spacedHeadingMarker.exec(searchable) || strictMarker.exec(searchable);
  if (!marker) {
    const looseMarker = /(?:^|\n|\s)Abstract\s+(?=[A-Z])/u;
    marker = looseMarker.exec(searchable.slice(0, 6000));
  }
  if (!marker) return "";
  const body = text.slice(marker.index + marker[0].length);
  const boundary = /(?:^|\n)\s*(?:(?:#{1,4}\s+|\*\*)?(?:\d+(?:\.\d+)*|[IVX]+)[.)]?\s+(?:Introduction|Background|Materials?|Methods?|Related\s+Work)\b|#{1,4}\s+(?!Abstract\b)|(?:Index\s+Terms?|Key\s*words?)\s*[:—–-]|\*\*[^*]+\*\*\s*\n)/iu;
  const boundaryMatch = boundary.exec(body);
  const abstract = boundaryMatch ? body.slice(0, boundaryMatch.index) : body.slice(0, 8000);
  return abstract
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    .replace(/<[^>]+>/gu, " ")
    .replace(/[*_`>#]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 8000);
}

export function selectBestAbstract({
  sourceText = "",
  sourceMode = "fulltext",
  openAlexAbstract = "",
  openAlexProvider = "OpenAlex",
  crossrefAbstract = "",
  semanticAbstract = "",
} = {}) {
  const extracted = extractPaperAbstract(sourceText);
  const inlineIntroduction = /\b(?:I|1)\.?\s+(?:INTRODUCTION|I\s*N\s*T\s*R\s*O\s*D\s*U\s*C\s*T\s*I\s*O\s*N)\b/iu;
  const extractedLooksContaminated = inlineIntroduction.test(extracted);
  if (extracted && !extractedLooksContaminated) {
    return {
      text: extracted,
      sourceMode,
      provider: sourceMode === "open-access-fulltext" ? "开放获取全文" : "本地全文",
    };
  }
  const fallbacks = [
    [openAlexAbstract, openAlexProvider],
    [crossrefAbstract, "Crossref"],
    [semanticAbstract, "Semantic Scholar"],
  ];
  const selected = fallbacks.find(([value]) => String(value || "").trim());
  if (selected) {
    return {
      text: String(selected[0]).replace(/\s+/gu, " ").trim().slice(0, 8000),
      sourceMode: "abstract",
      provider: selected[1],
    };
  }
  if (extracted) {
    return {
      text: extracted,
      sourceMode,
      provider: sourceMode === "open-access-fulltext" ? "开放获取全文" : "本地全文",
    };
  }
  return { text: "", sourceMode: "bibliographic-metadata", provider: "" };
}
