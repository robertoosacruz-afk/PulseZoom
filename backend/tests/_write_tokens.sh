#!/bin/bash
# Refresh Clerk test tokens/tickets into /tmp/qa_tokens.env
cd /app/backend && python /app/scripts/seed_test_session.py 2>/dev/null | awk '
/^admin /{r="ADMIN"} /^member /{r="MEMBER"}
/TOKEN=/{sub(/^ +TOKEN=/,""); print r"_TOKEN="$0}
/TICKET=/{sub(/^ +TICKET=/,""); print r"_TICKET="$0}' > /tmp/qa_tokens.env
cut -c1-20 /tmp/qa_tokens.env
