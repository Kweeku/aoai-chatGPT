# Backend tools module
from .gemini_search import gemini_web_search, execute_gemini_search, GEMINI_SEARCH_TOOL_DEFINITION

# Local tools registry - maps function names to their implementations
LOCAL_TOOLS = {
    "web_search": execute_gemini_search
}

# Tool definitions for OpenAI function calling
LOCAL_TOOL_DEFINITIONS = [
    GEMINI_SEARCH_TOOL_DEFINITION
]

__all__ = [
    'gemini_web_search',
    'execute_gemini_search', 
    'GEMINI_SEARCH_TOOL_DEFINITION',
    'LOCAL_TOOLS',
    'LOCAL_TOOL_DEFINITIONS'
]
