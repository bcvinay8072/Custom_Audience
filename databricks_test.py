from databricks.sdk import WorkspaceClient

w = WorkspaceClient(
    host="https://dbc-df8079fa-ef6c.cloud.databricks.com",
    token="dapi6a8539659f6dee10aa44886fdc9a4b36"
)

run = w.pipelines.list_pipelines()

print(f"Run ID: {run.run_id}")

# from databricks.sdk import WorkspaceClient

# w = WorkspaceClient(
#     host="https://dbc-df8079fa-ef6c.cloud.databricks.com",
#     token="dapi6a8539659f6dee10aa44886fdc9a4b36"
# )

# print(w.current_user.me())