CREATE FULLTEXT INDEX shelter_desc IF NOT EXISTS FOR (s:Shelter) ON EACH [s.description];
CREATE FULLTEXT INDEX shelter_name IF NOT EXISTS FOR (s:Shelter) ON EACH [s.name, s.last];
CREATE VECTOR INDEX shelter_vec IF NOT EXISTS FOR (s:Shelter) ON (s.embedding) WITH [s.sex] OPTIONS {indexConfig: {`vector.dimensions`: 256, `vector.similarity_function`: 'cosine'}};
CREATE POINT INDEX shelter_loc IF NOT EXISTS FOR (s:Shelter) ON (s.loc);
CREATE INDEX shelter_sid IF NOT EXISTS FOR (s:Shelter) ON (s.sid);
CREATE INDEX report_rid IF NOT EXISTS FOR (r:Report) ON (r.rid)
