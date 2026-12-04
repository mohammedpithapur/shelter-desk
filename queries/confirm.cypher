// A desk worker confirms that report $rid is shelter record $sid.
// The confirmed candidate gets a high score; the report's other candidates drop to zero.
MATCH (r:Report {rid: $rid})
MATCH (s:Shelter {sid: $sid})
MERGE (r)-[c:CANDIDATE]->(s)
ON CREATE SET c.expanded = false
SET c.confirmed = true, c.base = $confirmed_score, c.score = $confirmed_score, c.next = $confirmed_score
WITH r, s
MATCH (r)-[o:CANDIDATE]->(other:Shelter) WHERE other <> s
SET o.base = 0.0, o.score = 0.0, o.next = 0.0
