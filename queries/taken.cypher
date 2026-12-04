// Once a shelter record is confirmed for one report, it is no longer a candidate for other reports.
MATCH (r:Report)-[c:CANDIDATE]->(s:Shelter {sid: $sid}) WHERE r.rid <> $rid
SET c.base = 0.0, c.score = 0.0, c.next = 0.0
