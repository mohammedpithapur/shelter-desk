// Graph-driven retrieval: add as candidates the companions of a relative's strong match,
// even if the description alone did not retrieve them (finds unnamed children via a parent).
MATCH (r:Report)-[:RELATIVE]-(r2:Report)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s:Shelter)
WHERE c2.score >= $min_score AND NOT (r)-[:CANDIDATE]->(s)
WITH DISTINCT r, s
CREATE (r)-[:CANDIDATE {base: 0.25 * vector.similarity.cosine(r.embedding, s.embedding), score: 0.0, next: 0.0, expanded: true}]->(s)
