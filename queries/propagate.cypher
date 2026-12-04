// One round of collective re-ranking over CANDIDATE edges (report r -> shelter record s).
// A candidate is supported when a relative of r has a strong candidate that arrived together with s.
// $rids limits the update to some reports (empty list = all), so the app can re-rank only the
// relatives of a report a person just confirmed.
MATCH (r:Report)-[c:CANDIDATE]->(s:Shelter)
WHERE size($rids) = 0 OR r.rid IN $rids
OPTIONAL MATCH (r)-[:RELATIVE]-(r2:Report)
OPTIONAL MATCH (r2)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s)
WITH c, r2, max(c2.score) AS best
WITH c, sum(coalesce(best, 0.0)) AS support
SET c.next = c.base + $w * support
