// Why is shelter record $sid a candidate for report $rid? Relatives' evidence, exactly as the
// propagate query counts it: a relative of the report has a candidate with base score >= $min_score
// who arrived at the shelter together with $sid. Support from each relative = w * that base score.
MATCH (r:Report {rid: $rid})-[:RELATIVE]-(r2:Report)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s:Shelter {sid: $sid})
WHERE c2.base >= $min_score
RETURN r2.rid AS relative_rid, r2.name AS relative_name, s2.sid AS via_sid, c2.base AS score, coalesce(c2.confirmed, false) AS confirmed
ORDER BY relative_rid, score DESC
