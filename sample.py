
from openai import OpenAI

# Initialize client
client = OpenAI(api_key="eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjIzZjIwMDMxODZAZHMuc3R1ZHkuaWl0bS5hYy5pbiIsImlhdCI6MTc5NDU0ODg4NSwiaXNzIjoiaHR0cHM6Ly9haXBpcGUub3JnIiwiYXVkIjoiYWlwaXBlLWFwaSIsImV4cCI6MTc5NTE1MzY4NX0.-oEWQfiuBTAd7r56uwNsnluzGyv8tIumbsdVniPGHX4", base_url="https://aipipe.org/openai/v1")

# Send a request
response = client.responses.create(
    model="gpt-5.6",
    input="Explain what a REST API is in simple terms."
)

# Print response
print(response.output_text)
