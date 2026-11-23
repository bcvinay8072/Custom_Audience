# from openai import OpenAI

# client = OpenAI(
#     base_url="https://aipipe.org/openai/v1",
#     api_key="eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjIzZjIwMDMxODZAZHMuc3R1ZHkuaWl0bS5hYy5pbiIsImlhdCI6MTc5NDk3NjkwNSwiaXNzIjoiaHR0cHM6Ly9haXBpcGUub3JnIiwiYXVkIjoiYWlwaXBlLWFwaSIsImV4cCI6MTc5NTU4MTcwNX0.bhthDxNxQejyR7nqW7AbvLNNqRth4TklY1Yshq1TgMg"  # llama.cpp doesn't validate it by default
# )

# response = client.chat.completions.create(
#     model="gpt-5-nano",
#     messages=[
#         {"role": "user", "content": "What is Machine Learning ?"}
#     ]
# )

# print(response.choices[0].message.content)


import os
import requests

url = "https://aipipe.org/geminiv1beta/models/gemini-3.1-flash-lite-preview:generateContet"
headers = {
    "x-goog-api-key": "eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjIzZjIwMDMxODZAZHMuc3R1ZHkuaWl0bS5hYy5pbiIsImlhdCI6MTc5NDk3NjkwNSwiaXNzIjoiaHR0cHM6Ly9haXBpcGUub3JnIiwiYXVkIjoiYWlwaXBlLWFwaSIsImV4cCI6MTc5NTU4MTcwNX0.bhthDxNxQejyR7nqW7AbvLNNqRth4TklY1Yshq1TgMg",
    "Content-Type": "application/json",
}
payload = {"contents": [{"parts": [{"text": "What is Machine Learning?"}]}]}

r = requests.post(url, headers=headers, json=payload)
r.raise_for_status()
print(r.json()["candidates"][0]["content"]["parts"][0]["text"])

# import os
# import requests

# url = "https://aipipe.org/openrouter/v1/models"
# token = "eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjIzZjIwMDMxODZAZHMuc3R1ZHkuaWl0bS5hYy5pbiIsImlhdCI6MTc5NDk3NjkwNSwiaXNzIjoiaHR0cHM6Ly9haXBpcGUub3JnIiwiYXVkIjoiYWlwaXBlLWFwaSIsImV4cCI6MTc5NTU4MTcwNX0.bhthDxNxQejyR7nqW7AbvLNNqRth4TklY1Yshq1TgMg"

# response = requests.get(url, headers={"Authorization": f"Bearer {token}"})
# response.raise_for_status()

# models = response.json().get("data", [])

# # Sort models alphabetically by ID
# models.sort(key=lambda m: m.get("id", ""))

# print(f"Found {len(models)} models:\n")
# print(f"{'MODEL ID':<45} | {'NAME':<40} | {'CONTEXT'}")
# print("-" * 100)

# for m in models:
#     model_id = m.get("id", "N/A")
#     name = m.get("name", "N/A")
#     context = m.get("context_length", "N/A")
    
#     # Truncate long strings so the columns stay aligned
#     print(f"{model_id[:44]:<45} | {name[:39]:<40} | {context}")
