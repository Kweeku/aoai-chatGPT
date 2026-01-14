"""
Gemini-powered web search tool for the chat application.
Uses Google's Gemini API with grounding to provide real-time web search capabilities.
"""

import os
import json
import logging
import httpx
from typing import Optional

# Gemini API configuration
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent"

# Tool definition for OpenAI function calling
GEMINI_SEARCH_TOOL_DEFINITION = {
    "type": "function",
    "function": {
        "name": "web_search",
        "description": "Search the web for current information using Google Search. Use this when you need to find up-to-date information, news, facts, or any information that might have changed recently. This tool provides real-time web search results.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The search query to look up on the web. Be specific and clear."
                },
                "context": {
                    "type": "string",
                    "description": "Optional additional context about what kind of information you're looking for (e.g., 'news', 'research', 'how-to', 'definition')."
                }
            },
            "required": ["query"]
        }
    }
}


async def gemini_web_search(query: str, context: Optional[str] = None) -> str:
    """
    Perform a web search using Gemini's grounding capability.
    
    Args:
        query: The search query
        context: Optional context about the type of information needed
        
    Returns:
        Search results as a formatted string
    """
    if not GEMINI_API_KEY:
        return json.dumps({
            "error": "Gemini API key not configured",
            "message": "Please set the GEMINI_API_KEY environment variable"
        })
    
    try:
        logging.info(f"Starting Gemini web search for: {query}")
        
        # Construct a concise prompt for Gemini with grounding
        search_prompt = f"Search for: {query}"
        if context:
            search_prompt += f" ({context})"
        
        search_prompt += "\n\nProvide a concise, accurate answer with key facts. Include source URLs."

        # Gemini API request with Google Search grounding
        request_body = {
            "contents": [
                {
                    "parts": [
                        {"text": search_prompt}
                    ]
                }
            ],
            "tools": [
                {
                    "google_search": {}
                }
            ],
            "generationConfig": {
                "temperature": 0.1,
                "topP": 0.8,
                "topK": 20,
                "maxOutputTokens": 2048
            }
        }
        
        headers = {
            "Content-Type": "application/json"
        }
        
        url = f"{GEMINI_API_URL}?key={GEMINI_API_KEY}"
        
        logging.info("Sending request to Gemini API...")
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                url,
                json=request_body,
                headers=headers
            )
            
            logging.info(f"Gemini API response status: {response.status_code}")
            
            if response.status_code != 200:
                error_text = response.text
                logging.error(f"Gemini API error: {response.status_code} - {error_text}")
                return json.dumps({
                    "error": f"Gemini API returned status {response.status_code}",
                    "details": error_text[:500]
                })
            
            result = response.json()
            
            # Extract the response text
            if "candidates" in result and len(result["candidates"]) > 0:
                candidate = result["candidates"][0]
                if "content" in candidate and "parts" in candidate["content"]:
                    parts = candidate["content"]["parts"]
                    text_parts = [part.get("text", "") for part in parts if "text" in part]
                    response_text = "\n".join(text_parts)
                    
                    # Extract grounding metadata if available
                    grounding_metadata = candidate.get("groundingMetadata", {})
                    search_entry_point = grounding_metadata.get("searchEntryPoint", {})
                    grounding_chunks = grounding_metadata.get("groundingChunks", [])
                    
                    # Build source references
                    sources = []
                    for chunk in grounding_chunks[:5]:  # Limit to top 5 sources
                        if "web" in chunk:
                            web_info = chunk["web"]
                            sources.append({
                                "title": web_info.get("title", ""),
                                "uri": web_info.get("uri", "")
                            })
                    
                    return json.dumps({
                        "query": query,
                        "results": response_text,
                        "sources": sources,
                        "search_performed": True
                    }, ensure_ascii=False)
                    
            return json.dumps({
                "error": "No results returned from Gemini",
                "query": query
            })
            
    except httpx.TimeoutException:
        logging.error(f"Timeout while searching for: {query}")
        return json.dumps({
            "error": "Search request timed out",
            "query": query
        })
    except Exception as e:
        logging.exception(f"Error during Gemini web search: {e}")
        return json.dumps({
            "error": str(e),
            "query": query
        })


async def execute_gemini_search(arguments: str) -> str:
    """
    Execute the Gemini search tool with the given arguments.
    This is the entry point called by the function calling handler.
    
    Args:
        arguments: JSON string containing the function arguments
        
    Returns:
        Search results as a string
    """
    try:
        args = json.loads(arguments)
        query = args.get("query", "")
        context = args.get("context")
        
        if not query:
            return json.dumps({"error": "No search query provided"})
        
        return await gemini_web_search(query, context)
        
    except json.JSONDecodeError as e:
        logging.error(f"Error parsing arguments: {e}")
        return json.dumps({"error": f"Invalid arguments format: {str(e)}"})
    except Exception as e:
        logging.exception(f"Error executing search: {e}")
        return json.dumps({"error": str(e)})
