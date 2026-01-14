"""
Web browsing tool for the chat application.
Allows the AI to fetch and read content from web pages.
"""

import httpx
import logging
import re
from typing import Optional
from bs4 import BeautifulSoup
from urllib.parse import urlparse

# Tool definition for OpenAI function calling
WEB_BROWSE_TOOL_DEFINITION = {
    "type": "function",
    "function": {
        "name": "browse_web",
        "description": "Fetches and reads the content of a web page. Use this when the user asks you to read, summarize, or get information from a specific URL or website. Returns the main text content of the page.",
        "parameters": {
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "The full URL of the web page to read (must start with http:// or https://)"
                },
                "extract_type": {
                    "type": "string",
                    "enum": ["text", "links", "all"],
                    "description": "What to extract from the page: 'text' for main content, 'links' for all links, 'all' for both. Default is 'text'."
                }
            },
            "required": ["url"]
        }
    }
}


def clean_text(text: str) -> str:
    """Clean and normalize extracted text."""
    # Remove excessive whitespace
    text = re.sub(r'\s+', ' ', text)
    # Remove leading/trailing whitespace from lines
    lines = [line.strip() for line in text.split('\n')]
    # Remove empty lines and rejoin
    text = '\n'.join(line for line in lines if line)
    return text.strip()


def extract_main_content(soup: BeautifulSoup) -> str:
    """Extract main readable content from the page."""
    # Remove script, style, nav, footer, header elements
    for element in soup(['script', 'style', 'nav', 'footer', 'header', 'aside', 
                         'form', 'noscript', 'iframe', 'svg', 'canvas']):
        element.decompose()
    
    # Try to find main content areas
    main_content = None
    
    # Look for common main content containers
    content_selectors = [
        'main',
        'article',
        '[role="main"]',
        '.main-content',
        '.content',
        '.post-content',
        '.entry-content',
        '.article-content',
        '#content',
        '#main',
        '#main-content'
    ]
    
    for selector in content_selectors:
        main_content = soup.select_one(selector)
        if main_content:
            break
    
    # Fall back to body if no main content found
    if not main_content:
        main_content = soup.body if soup.body else soup
    
    # Extract text
    text = main_content.get_text(separator='\n', strip=True)
    return clean_text(text)


def extract_links(soup: BeautifulSoup, base_url: str) -> list:
    """Extract all links from the page."""
    links = []
    for a in soup.find_all('a', href=True):
        href = a['href']
        text = a.get_text(strip=True)
        
        # Skip empty links, javascript links, and anchors
        if not href or href.startswith('javascript:') or href == '#':
            continue
        
        # Convert relative URLs to absolute
        if href.startswith('/'):
            parsed = urlparse(base_url)
            href = f"{parsed.scheme}://{parsed.netloc}{href}"
        elif not href.startswith(('http://', 'https://')):
            href = f"{base_url.rstrip('/')}/{href}"
        
        links.append({
            "text": text[:100] if text else "(no text)",
            "url": href
        })
    
    # Deduplicate and limit
    seen = set()
    unique_links = []
    for link in links:
        if link['url'] not in seen:
            seen.add(link['url'])
            unique_links.append(link)
            if len(unique_links) >= 50:  # Limit to 50 links
                break
    
    return unique_links


def extract_metadata(soup: BeautifulSoup) -> dict:
    """Extract page metadata."""
    metadata = {}
    
    # Title
    title_tag = soup.find('title')
    if title_tag:
        metadata['title'] = title_tag.get_text(strip=True)
    
    # Meta description
    meta_desc = soup.find('meta', attrs={'name': 'description'})
    if meta_desc and meta_desc.get('content'):
        metadata['description'] = meta_desc['content']
    
    # Open Graph title
    og_title = soup.find('meta', attrs={'property': 'og:title'})
    if og_title and og_title.get('content'):
        metadata['og_title'] = og_title['content']
    
    # Open Graph description
    og_desc = soup.find('meta', attrs={'property': 'og:description'})
    if og_desc and og_desc.get('content'):
        metadata['og_description'] = og_desc['content']
    
    return metadata


async def browse_web(url: str, extract_type: str = "text") -> dict:
    """
    Fetch and parse a web page, returning its content.
    
    Args:
        url: The URL to fetch
        extract_type: What to extract - 'text', 'links', or 'all'
    
    Returns:
        dict with 'success', 'content', 'error' keys
    """
    # Validate URL
    if not url:
        return {
            "success": False,
            "error": "No URL provided"
        }
    
    # Ensure URL has scheme
    if not url.startswith(('http://', 'https://')):
        url = 'https://' + url
    
    # Validate URL format
    try:
        parsed = urlparse(url)
        if not parsed.netloc:
            return {
                "success": False,
                "error": "Invalid URL format"
            }
    except Exception:
        return {
            "success": False,
            "error": "Invalid URL format"
        }
    
    try:
        # Fetch the page
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
        }
        
        async with httpx.AsyncClient(follow_redirects=True, timeout=30.0) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
        
        # Check content type
        content_type = response.headers.get('content-type', '')
        if 'text/html' not in content_type and 'application/xhtml' not in content_type:
            return {
                "success": False,
                "error": f"URL does not return HTML content (got {content_type})"
            }
        
        # Parse HTML
        soup = BeautifulSoup(response.text, 'html.parser')
        
        # Extract metadata
        metadata = extract_metadata(soup)
        
        result = {
            "success": True,
            "url": str(response.url),  # Final URL after redirects
            "metadata": metadata
        }
        
        # Extract requested content
        if extract_type in ["text", "all"]:
            text_content = extract_main_content(soup)
            # Limit text length to avoid token limits
            if len(text_content) > 15000:
                text_content = text_content[:15000] + "\n\n[Content truncated due to length...]"
            result["text_content"] = text_content
        
        if extract_type in ["links", "all"]:
            result["links"] = extract_links(soup, url)
        
        return result
        
    except httpx.HTTPStatusError as e:
        return {
            "success": False,
            "error": f"HTTP error {e.response.status_code}: {e.response.reason_phrase}"
        }
    except httpx.TimeoutException:
        return {
            "success": False,
            "error": "Request timed out after 30 seconds"
        }
    except httpx.RequestError as e:
        return {
            "success": False,
            "error": f"Failed to fetch URL: {str(e)}"
        }
    except Exception as e:
        logging.exception(f"Error browsing web: {e}")
        return {
            "success": False,
            "error": f"An error occurred: {str(e)}"
        }


def format_browse_result(result: dict) -> str:
    """Format the browse result for the AI model."""
    if not result.get("success"):
        return f"Error fetching web page: {result.get('error', 'Unknown error')}"
    
    parts = []
    
    # Add URL
    parts.append(f"URL: {result.get('url', 'Unknown')}")
    
    # Add metadata
    metadata = result.get("metadata", {})
    if metadata.get("title"):
        parts.append(f"Title: {metadata['title']}")
    if metadata.get("description"):
        parts.append(f"Description: {metadata['description']}")
    
    parts.append("")  # Empty line
    
    # Add text content
    if "text_content" in result:
        parts.append("=== Page Content ===")
        parts.append(result["text_content"])
    
    # Add links
    if "links" in result:
        parts.append("\n=== Links Found ===")
        for link in result["links"][:20]:  # Limit displayed links
            parts.append(f"- {link['text']}: {link['url']}")
    
    return "\n".join(parts)
