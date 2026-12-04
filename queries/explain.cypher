// Why is shelter record $sid a candidate for report $rid? Relatives' evidence:
// a relative of the report has a strong candidate who arrived at the shelter together with $sid.
MATCH (r:Report {rid: $rid})-[:RELATIVE]-(r2:Report)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s:Shelter {sid: $sid})
WHERE c2.score >= $min_score
RETURN r2.rid AS relative_rid, r2.name AS relative_name, s2.sid AS via_sid, c2.score AS score, coalesce(c2.confirmed, false) AS confirmed
ORDER BY score DESC
