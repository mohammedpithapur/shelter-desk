// One round of collective re-ranking over CANDIDATE edges (report r -> shelter record s).
// A candidate is supported when a relative of r has a strong candidate (score >= $min) that
// arrived together with s. Weak relative candidates give no support, so a person who arrived
// alone is not pushed down by noise. $rids limits the update to some reports (empty = all),
// so the app can re-rank only the relatives of a report a person just confirmed.
// Tuned on seed 1 only: w = 0.25, min = 0.8, one round.
MATCH (r:Report)-[c:CANDIDATE]->(s:Shelter)
WHERE size($rids) = 0 OR r.rid IN $rids
OPTIONAL MATCH (r)-[:RELATIVE]-(r2:Report)
OPTIONAL MATCH (r2)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s)
WITH c, r2, max(c2.score) AS best
WITH c, sum(CASE WHEN best IS NULL OR best < $min THEN 0.0 ELSE best END) AS support
SET c.next = c.base + $w * support
