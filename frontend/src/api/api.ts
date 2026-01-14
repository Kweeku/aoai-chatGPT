import { chatHistorySampleData } from '../constants/chatHistory'

import { ChatMessage, Conversation, ConversationRequest, CosmosDBHealth, CosmosDBStatus, UserInfo } from './models'

// Retry utility for transient failures
async function fetchWithRetry(
  url: string, 
  options: RequestInit, 
  maxRetries = 3, 
  timeoutMs = 30000
): Promise<Response> {
  let lastError: Error | null = null
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
    
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      })
      clearTimeout(timeoutId)
      
      // Don't retry on client errors (4xx), only on server errors (5xx) or network issues
      if (response.ok || (response.status >= 400 && response.status < 500)) {
        return response
      }
      
      // Server error - retry
      lastError = new Error(`Server error: ${response.status}`)
      console.warn(`Attempt ${attempt}/${maxRetries} failed with status ${response.status}`)
      
    } catch (error: unknown) {
      clearTimeout(timeoutId)
      lastError = error instanceof Error ? error : new Error(String(error))
      
      if (lastError.name === 'AbortError') {
        console.warn(`Attempt ${attempt}/${maxRetries} timed out after ${timeoutMs}ms`)
      } else {
        console.warn(`Attempt ${attempt}/${maxRetries} failed:`, lastError.message)
      }
    }
    
    // Wait before retrying (exponential backoff: 1s, 2s, 4s)
    if (attempt < maxRetries) {
      await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000))
    }
  }
  
  throw lastError || new Error('All retry attempts failed')
}

export async function conversationApi(options: ConversationRequest, abortSignal: AbortSignal): Promise<Response> {
  const response = await fetch('/conversation', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messages: options.messages
    }),
    signal: abortSignal
  })

  return response
}

export async function getUserInfo(): Promise<UserInfo[]> {
  const response = await fetch('/.auth/me')
  if (!response.ok) {
    console.log('No identity provider found. Access to chat will be blocked.')
    return []
  }

  const payload = await response.json()
  return payload
}

// export const fetchChatHistoryInit = async (): Promise<Conversation[] | null> => {
export const fetchChatHistoryInit = (): Conversation[] | null => {
  // Make initial API call here

  return chatHistorySampleData
}

export const historyList = async (offset = 0): Promise<Conversation[] | null> => {
  try {
    const response = await fetchWithRetry(
      `/history/list?offset=${offset}`,
      { method: 'GET' },
      3,  // max 3 retries
      30000  // 30 second timeout per attempt
    )
    
    if (!response.ok) {
      console.error('Failed to load history:', response.status)
      return null
    }
    
    const payload = await response.json()
    if (!Array.isArray(payload)) {
      console.error('There was an issue fetching your data.')
      return null
    }
    // Only load conversation metadata, not all messages (for performance)
    const conversations: Conversation[] = payload.map((conv: any) => {
      const conversation: Conversation = {
        id: conv.id,
        title: conv.title,
        date: conv.createdAt,
        messages: [] // Messages will be loaded when conversation is selected
      }
      return conversation
    })
    return conversations
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err))
    console.error('Failed to load history after retries:', error.message)
    return null
  }
}

export const historyRead = async (convId: string): Promise<ChatMessage[]> => {
  try {
    const response = await fetchWithRetry(
      '/history/read',
      {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: convId
        }),
        headers: {
          'Content-Type': 'application/json'
        }
      },
      3,  // max 3 retries
      60000  // 60 second timeout per attempt (longer for image-heavy conversations)
    )
    
    if (!response.ok) {
      console.error('Failed to load conversation:', response.status)
      return []
    }
    
    const payload = await response.json()
    const messages: ChatMessage[] = []
    if (payload?.messages) {
      payload.messages.forEach((msg: any) => {
        const message: ChatMessage = {
          id: msg.id,
          role: msg.role,
          date: msg.createdAt,
          content: msg.content,
          feedback: msg.feedback ?? undefined
        }
        messages.push(message)
      })
    }
    return messages
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err))
    console.error('Failed to load conversation after retries:', error.message)
    return []
  }
}

export const historyGenerate = async (
  options: ConversationRequest,
  abortSignal: AbortSignal,
  convId?: string
): Promise<Response> => {
  let body
  if (convId) {
    body = JSON.stringify({
      conversation_id: convId,
      messages: options.messages
    })
  } else {
    body = JSON.stringify({
      messages: options.messages
    })
  }
  const response = await fetch('/history/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: body,
    signal: abortSignal
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      return new Response()
    })
  return response
}

export const historyUpdate = async (messages: ChatMessage[], convId: string): Promise<Response> => {
  const response = await fetch('/history/update', {
    method: 'POST',
    body: JSON.stringify({
      conversation_id: convId,
      messages: messages
    }),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(async res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}

export const historyDelete = async (convId: string): Promise<Response> => {
  const response = await fetch('/history/delete', {
    method: 'DELETE',
    body: JSON.stringify({
      conversation_id: convId
    }),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}

export const historyDeleteAll = async (): Promise<Response> => {
  const response = await fetch('/history/delete_all', {
    method: 'DELETE',
    body: JSON.stringify({}),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}

export const historyClear = async (convId: string): Promise<Response> => {
  const response = await fetch('/history/clear', {
    method: 'POST',
    body: JSON.stringify({
      conversation_id: convId
    }),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}

export const historyRename = async (convId: string, title: string): Promise<Response> => {
  const response = await fetch('/history/rename', {
    method: 'POST',
    body: JSON.stringify({
      conversation_id: convId,
      title: title
    }),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue fetching your data.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}

export const historyEnsure = async (): Promise<CosmosDBHealth> => {
  try {
    const response = await fetchWithRetry(
      '/history/ensure',
      { method: 'GET' },
      3,  // max 3 retries
      30000  // 30 second timeout
    )
    
    const respJson = await response.json()
    let formattedResponse
    if (respJson.message) {
      formattedResponse = CosmosDBStatus.Working
    } else {
      if (response.status === 500) {
        formattedResponse = CosmosDBStatus.NotWorking
      } else if (response.status === 401) {
        formattedResponse = CosmosDBStatus.InvalidCredentials
      } else if (response.status === 422) {
        formattedResponse = respJson.error
      } else {
        formattedResponse = CosmosDBStatus.NotConfigured
      }
    }
    if (!response.ok) {
      return {
        cosmosDB: false,
        status: formattedResponse
      }
    } else {
      return {
        cosmosDB: true,
        status: formattedResponse
      }
    }
  } catch (err) {
    console.error('Failed to check CosmosDB status after retries:', err)
    return {
      cosmosDB: false,
      status: CosmosDBStatus.NotWorking
    }
  }
}

export const frontendSettings = async (): Promise<Response | null> => {
  try {
    const response = await fetchWithRetry(
      '/frontend_settings',
      { method: 'GET' },
      3,  // max 3 retries
      15000  // 15 second timeout
    )
    return response.json()
  } catch (err) {
    console.error('Failed to fetch frontend settings after retries:', err)
    return null
  }
}
export const historyMessageFeedback = async (messageId: string, feedback: string): Promise<Response> => {
  const response = await fetch('/history/message_feedback', {
    method: 'POST',
    body: JSON.stringify({
      message_id: messageId,
      message_feedback: feedback
    }),
    headers: {
      'Content-Type': 'application/json'
    }
  })
    .then(res => {
      return res
    })
    .catch(_err => {
      console.error('There was an issue logging feedback.')
      const errRes: Response = {
        ...new Response(),
        ok: false,
        status: 500
      }
      return errRes
    })
  return response
}
