#!/bin/sh
set -eu
exec docker exec -i dsi-sql-revision sh -c '
  export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"
  exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -d DSIMarket_Revision -b -y 0 -w 65535
'
