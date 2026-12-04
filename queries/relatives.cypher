MATCH (r:Report {rid: $rid})-[:RELATIVE]-(r2:Report) RETURN collect(DISTINCT r2.rid) AS rids
