import { useContext, useState } from 'react'
import { FontIcon, Stack, TextField } from '@fluentui/react'
import { SendRegular, DismissCircleFilled } from '@fluentui/react-icons'

import Send from '../../assets/Send.svg'

import styles from './QuestionInput.module.css'
import { ChatMessage } from '../../api'
import { AppStateContext } from '../../state/AppProvider'
import { resizeImage } from '../../utils/resizeImage'

interface Props {
  onSend: (question: ChatMessage['content'], id?: string) => void
  disabled: boolean
  placeholder?: string
  clearOnSend?: boolean
  conversationId?: string
}

export const QuestionInput = ({ onSend, disabled, placeholder, clearOnSend, conversationId }: Props) => {
  const [question, setQuestion] = useState<string>('')
  const [base64Images, setBase64Images] = useState<string[]>([]);

  const appStateContext = useContext(AppStateContext)
  const OYD_ENABLED = appStateContext?.state.frontendSettings?.oyd_enabled || false;

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;

    if (files && files.length > 0) {
      const newImages: string[] = [];
      
      for (let i = 0; i < files.length; i++) {
        try {
          const resizedBase64 = await resizeImage(files[i], 800, 800);
          newImages.push(resizedBase64);
        } catch (error) {
          console.error('Error processing file:', files[i].name, error);
        }
      }
      
      setBase64Images(prev => [...prev, ...newImages]);
    }
    
    // Reset the input so the same file can be selected again
    event.target.value = '';
  };

  const removeImage = (index: number) => {
    setBase64Images(prev => prev.filter((_, i) => i !== index));
  };

  const sendQuestion = () => {
    if (disabled || !question.trim()) {
      return
    }

    // Build message content with text and multiple images
    let questionContent: ChatMessage["content"];
    
    if (base64Images.length > 0) {
      const contentParts: Array<{type: 'text'; text: string} | {type: 'image_url'; image_url: {url: string}}> = [
        { type: "text" as const, text: question }
      ];
      
      base64Images.forEach(img => {
        contentParts.push({ type: "image_url" as const, image_url: { url: img } });
      });
      
      questionContent = contentParts;
    } else {
      questionContent = question.toString();
    }

    if (conversationId && questionContent !== undefined) {
      onSend(questionContent, conversationId)
    } else {
      onSend(questionContent)
    }
    
    setBase64Images([]);

    if (clearOnSend) {
      setQuestion('')
    }
  }

  const onEnterPress = (ev: React.KeyboardEvent<Element>) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !(ev.nativeEvent?.isComposing === true)) {
      ev.preventDefault()
      sendQuestion()
    }
  }

  const onQuestionChange = (_ev: React.FormEvent<HTMLInputElement | HTMLTextAreaElement>, newValue?: string) => {
    setQuestion(newValue || '')
  }

  const sendQuestionDisabled = disabled || !question.trim()

  return (
    <Stack horizontal className={styles.questionInputContainer}>
      {base64Images.length > 0 && (
        <div className={styles.uploadedImagesContainer}>
          {base64Images.map((img, index) => (
            <div key={index} className={styles.uploadedImageWrapper}>
              <img className={styles.uploadedImage} src={img} alt={`Upload ${index + 1}`} />
              <button 
                className={styles.removeImageButton}
                onClick={() => removeImage(index)}
                aria-label={`Remove image ${index + 1}`}
                type="button"
              >
                <DismissCircleFilled className={styles.removeImageIcon} />
              </button>
            </div>
          ))}
        </div>
      )}
      <TextField
        className={styles.questionInputTextArea}
        placeholder={placeholder}
        multiline
        resizable={false}
        borderless
        value={question}
        onChange={onQuestionChange}
        onKeyDown={onEnterPress}
      />
      {!OYD_ENABLED && (
        <div className={styles.fileInputContainer}>
          <input
            type="file"
            id="fileInput"
            onChange={(event) => handleImageUpload(event)}
            accept="image/*"
            multiple
            className={styles.fileInput}
          />
          <label htmlFor="fileInput" className={styles.fileLabel} aria-label='Upload Images'>
            <FontIcon
              className={styles.fileIcon}
              iconName={'PhotoCollection'}
              aria-label='Upload Images'
            />
            {base64Images.length > 0 && (
              <span className={styles.imageCount}>{base64Images.length}</span>
            )}
          </label>
        </div>
      )}
      <div
        className={styles.questionInputSendButtonContainer}
        role="button"
        tabIndex={0}
        aria-label="Ask question button"
        onClick={sendQuestion}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ' ? sendQuestion() : null)}>
        {sendQuestionDisabled ? (
          <SendRegular className={styles.questionInputSendButtonDisabled} />
        ) : (
          <img src={Send} className={styles.questionInputSendButton} alt="Send Button" />
        )}
      </div>
      <div className={styles.questionInputBottomBorder} />
    </Stack>
  )
}
