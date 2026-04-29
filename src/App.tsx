import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Layout,
  Card,
  Button,
  Select,
  Progress,
  Statistic,
  Row,
  Col,
  Collapse,
  List,
  Tag,
  Modal,
  message,
  Empty,
  Tabs,
  Spin,
  Form,
  Divider,
  Popconfirm,
  Tooltip,
} from 'antd'
import {
  FolderOpenOutlined,
  ScanOutlined,
  CopyOutlined,
  FileImageOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  WarningOutlined,
  ClockCircleOutlined,
  ReloadOutlined,
  FolderAddOutlined,
  PictureOutlined,
  HistoryOutlined,
  DeleteOutlined,
  FileTextOutlined,
  ExclamationCircleOutlined,
  SettingOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons'
import { format } from 'date-fns'
import type { ImageInfo, ProcessRecord, ProcessResult } from './types/electron'

const { Header, Content } = Layout
const { Panel } = Collapse
const { TabPane } = Tabs
const { Option } = Select

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

function groupImagesByDate(
  images: ImageInfo[],
  dateField: 'exif' | 'modified'
): Record<string, ImageInfo[]> {
  const groups: Record<string, ImageInfo[]> = {}
  
  images.forEach((image) => {
    let dateStr: string
    
    if (dateField === 'exif' && image.exifDate) {
      const date = new Date(image.exifDate)
      dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    } else if (image.modifiedDate) {
      const date = new Date(image.modifiedDate)
      dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    } else {
      dateStr = '未知日期'
    }
    
    if (!groups[dateStr]) {
      groups[dateStr] = []
    }
    groups[dateStr].push(image)
  })
  
  return groups
}

function getDuplicateImages(images: ImageInfo[]): Set<string> {
  const hashMap = new Map<string, number>()
  const duplicates = new Set<string>()
  
  images.forEach((image) => {
    if (image.hash) {
      const count = hashMap.get(image.hash) || 0
      if (count > 0) {
        duplicates.add(image.path)
      }
      hashMap.set(image.hash, count + 1)
    }
  })
  
  return duplicates
}

function App() {
  const [sourceDir, setSourceDir] = useState<string>('')
  const [outputDir, setOutputDir] = useState<string>('')
  const [images, setImages] = useState<ImageInfo[]>([])
  const [dateField, setDateField] = useState<'exif' | 'modified'>('exif')
  const [isScanning, setIsScanning] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [scanProgress, setScanProgress] = useState(0)
  const [scanTotal, setScanTotal] = useState(0)
  const [scanFile, setScanFile] = useState('')
  const [readProgress, setReadProgress] = useState(0)
  const [readTotal, setReadTotal] = useState(0)
  const [records, setRecords] = useState<ProcessRecord[]>([])
  const [activeTab, setActiveTab] = useState('scan')
  const [showResultModal, setShowResultModal] = useState(false)
  const [lastResult, setLastResult] = useState<ProcessResult | null>(null)
  const [testFolderPath, setTestFolderPath] = useState('')
  const [testFolderSummary, setTestFolderSummary] = useState<any>(null)
  const [isCreatingTestFolder, setIsCreatingTestFolder] = useState(false)
  
  const messageApi = message.useMessage()[0]
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true
    
    loadRecords()
    
    window.electronAPI.onScanProgress((_, data) => {
      setScanTotal(data.total)
      setScanFile(data.file)
    })
    
    window.electronAPI.onReadProgress((_, data) => {
      setReadProgress(data.current)
      setReadTotal(data.total)
    })
    
    return () => {
      window.electronAPI.removeScanProgressListener()
      window.electronAPI.removeReadProgressListener()
    }
  }, [])

  const loadRecords = async () => {
    const result = await window.electronAPI.loadRecords()
    if (result.success) {
      setRecords(result.records)
    } else if (result.error) {
      messageApi.warning({
        content: '加载历史记录失败',
        duration: 3,
      })
    }
  }

  const handleSelectSourceDir = async () => {
    const dir = await window.electronAPI.selectDirectory()
    if (dir) {
      setSourceDir(dir)
      setImages([])
      setTestFolderPath('')
    }
  }

  const handleSelectOutputDir = async () => {
    const dir = await window.electronAPI.selectDirectory()
    if (dir) {
      setOutputDir(dir)
    }
  }

  const handleScanImages = async () => {
    if (!sourceDir) {
      messageApi.warning({
        content: '请先选择源文件夹',
        duration: 3,
      })
      return
    }
    
    setIsScanning(true)
    setScanProgress(0)
    setScanTotal(0)
    setReadProgress(0)
    setReadTotal(0)
    setImages([])
    setTestFolderPath('')
    
    try {
      const result = await window.electronAPI.scanImages(sourceDir)
      
      if (result.success) {
        setImages(result.images)
        
        const errorCount = result.images.filter((img) => img.error).length
        const validCount = result.images.length - errorCount
        
        if (errorCount > 0) {
          messageApi.warning({
            content: `扫描完成，发现 ${validCount} 张有效图片，${errorCount} 个文件无法读取`,
            duration: 4,
          })
        } else {
          messageApi.success({
            content: `扫描完成，共发现 ${validCount} 张图片`,
            duration: 3,
          })
        }
      } else {
        messageApi.error({
          content: result.error || '扫描失败',
          duration: 4,
        })
      }
    } catch (error) {
      messageApi.error({
        content: '扫描过程中发生错误',
        duration: 4,
      })
    } finally {
      setIsScanning(false)
      setScanProgress(0)
      setReadProgress(0)
    }
  }

  const handleCreateTestFolder = async () => {
    if (!sourceDir) {
      messageApi.warning({
        content: '请先选择一个文件夹作为测试目录的父目录',
        duration: 3,
      })
      return
    }
    
    setIsCreatingTestFolder(true)
    setImages([])
    
    try {
      const result = await window.electronAPI.createTestFolder(sourceDir)
      
      if (result.success && result.path) {
        setTestFolderPath(result.path)
        setTestFolderSummary((result as any).summary || null)
        messageApi.success({
          content: '测试文件夹创建成功，包含多种测试场景',
          duration: 4,
        })
      } else {
        messageApi.error({
          content: result.error || '创建测试文件夹失败',
          duration: 4,
        })
      }
    } catch (error) {
      messageApi.error({
        content: '创建测试文件夹时发生错误',
        duration: 4,
      })
    } finally {
      setIsCreatingTestFolder(false)
    }
  }

  const handleProcessImages = async () => {
    if (images.length === 0) {
      messageApi.warning({
        content: '没有可处理的图片，请先扫描文件夹',
        duration: 3,
      })
      return
    }
    
    if (!outputDir) {
      messageApi.warning({
        content: '请选择输出目录',
        duration: 3,
      })
      return
    }
    
    setIsProcessing(true)
    
    try {
      const result = await window.electronAPI.copyImages({
        images,
        outputDir,
        dateField,
      })
      
      setLastResult(result)
      setShowResultModal(true)
      
      await loadRecords()
      
      if (result.failed > 0) {
        messageApi.warning({
          content: `处理完成：完成 ${result.completed} 个，失败 ${result.failed} 个，跳过 ${result.skipped} 个`,
          duration: 4,
        })
      } else {
        messageApi.success({
          content: `处理完成：完成 ${result.completed} 个，跳过 ${result.skipped} 个`,
          duration: 3,
        })
      }
    } catch (error) {
      messageApi.error({
        content: '处理过程中发生错误',
        duration: 4,
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleClearRecords = async () => {
    const result = await window.electronAPI.clearRecords()
    if (result.success) {
      setRecords([])
      messageApi.success({
        content: '历史记录已清除',
        duration: 3,
      })
    } else {
      messageApi.error({
        content: result.error || '清除记录失败',
        duration: 4,
      })
    }
  }

  const handleOpenDirectory = async (dirPath: string) => {
    const result = await window.electronAPI.openDirectory(dirPath)
    if (!result.success) {
      messageApi.error({
        content: result.error || '无法打开目录',
        duration: 4,
      })
    }
  }

  const groupedImages = groupImagesByDate(images, dateField)
  const duplicatePaths = getDuplicateImages(images)
  const sortedGroups = Object.keys(groupedImages).sort((a, b) => {
    if (a === '未知日期') return 1
    if (b === '未知日期') return -1
    return b.localeCompare(a)
  })

  const validImages = images.filter((img) => !img.error)
  const errorImages = images.filter((img) => img.error)
  const duplicates = images.filter((img) => duplicatePaths.has(img.path))

  const groupedRecords: Record<string, ProcessRecord[]> = {
    completed: [],
    failed: [],
    skipped: [],
  }
  
  records.forEach((record) => {
    if (groupedRecords[record.status]) {
      groupedRecords[record.status].push(record)
    }
  })

  return (
    <Layout style={{ height: '100vh' }}>
      <Header className="page-header">
        <div className="page-title">
          <PictureOutlined style={{ fontSize: 24 }} />
          图片整理工具
        </div>
      </Header>
      
      <Content>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={24} md={6}>
            <Card size="small" className="stat-card pending">
              <Statistic
                title="待处理"
                value={validImages.length}
                prefix={<ClockCircleOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={24} md={6}>
            <Card size="small" className="stat-card completed">
              <Statistic
                title="已完成"
                value={records.filter((r) => r.status === 'completed').length}
                prefix={<CheckCircleOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={24} md={6}>
            <Card size="small" className="stat-card failed">
              <Statistic
                title="失败"
                value={errorImages.length + records.filter((r) => r.status === 'failed').length}
                prefix={<CloseCircleOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={24} md={6}>
            <Card size="small" className="stat-card skipped">
              <Statistic
                title="跳过"
                value={records.filter((r) => r.status === 'skipped').length}
                prefix={<WarningOutlined />}
              />
            </Card>
          </Col>
        </Row>

        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          style={{ marginTop: 20 }}
          size="large"
        >
          <TabPane
            tab={
              <span>
                <ScanOutlined /> 图片扫描
              </span>
            }
            key="scan"
          >
            <Card>
              <div className="action-section">
                <div className="section-title">
                  <FolderOpenOutlined /> 文件夹选择
                </div>
                
                <Row gutter={[16, 16]}>
                  <Col xs={24} md={12}>
                    <div className="config-item">
                      <label>源文件夹</label>
                      <div className="action-buttons">
                        <Button
                          type="primary"
                          icon={<FolderOpenOutlined />}
                          onClick={handleSelectSourceDir}
                          disabled={isScanning}
                        >
                          选择源文件夹
                        </Button>
                        <Button
                          icon={<ScanOutlined />}
                          onClick={handleScanImages}
                          loading={isScanning}
                          disabled={!sourceDir}
                        >
                          开始扫描
                        </Button>
                      </div>
                      {sourceDir && <div className="folder-path">{sourceDir}</div>}
                    </div>
                  </Col>
                  
                  <Col xs={24} md={12}>
                    <div className="config-item">
                      <label>输出文件夹</label>
                      <div className="action-buttons">
                        <Button
                          icon={<FolderOpenOutlined />}
                          onClick={handleSelectOutputDir}
                          disabled={isProcessing}
                        >
                          选择输出目录
                        </Button>
                        <Button
                          type="primary"
                          icon={<CopyOutlined />}
                          onClick={handleProcessImages}
                          loading={isProcessing}
                          disabled={images.length === 0 || !outputDir}
                        >
                          开始整理
                        </Button>
                      </div>
                      {outputDir && <div className="folder-path">{outputDir}</div>}
                    </div>
                  </Col>
                </Row>

                <Divider />

                <div className="section-title">
                  <SettingOutlined /> 整理设置
                </div>
                
                <div className="config-row">
                  <div className="config-item">
                    <label>日期类型</label>
                    <Select
                      value={dateField}
                      onChange={(val: 'exif' | 'modified') => setDateField(val)}
                      style={{ width: 200 }}
                      disabled={isProcessing}
                    >
                      <Option value="exif">拍摄日期 (EXIF)</Option>
                      <Option value="modified">文件修改日期</Option>
                    </Select>
                  </div>
                </div>

                <Divider />

                <div className="section-title">
                  <FolderAddOutlined /> 测试功能
                </div>
                
                <div className="action-buttons">
                  <Button
                    icon={<FolderAddOutlined />}
                    onClick={handleCreateTestFolder}
                    loading={isCreatingTestFolder}
                    disabled={!sourceDir || isScanning}
                  >
                    生成测试文件夹
                  </Button>
                  {testFolderPath && (
                    <Button
                      type="link"
                      onClick={() => handleOpenDirectory(testFolderPath)}
                    >
                      打开测试文件夹
                    </Button>
                  )}
                </div>
                
                {testFolderPath && (
                  <Card
                    size="small"
                    style={{ marginTop: 16, background: '#e6f7ff', borderColor: '#91d5ff' }}
                    title={
                      <span>
                        <FolderAddOutlined style={{ marginRight: 8 }} />
                        测试文件夹已创建
                      </span>
                    }
                    extra={
                      <Button
                        type="link"
                        size="small"
                        onClick={() => handleOpenDirectory(testFolderPath)}
                      >
                        <FolderOpenOutlined /> 打开
                      </Button>
                    }
                  >
                    <div className="path" style={{ marginBottom: 12 }}>
                      {testFolderPath}
                    </div>
                    
                    {testFolderSummary && (
                      <Row gutter={[16, 12]}>
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            📅 不同月份文件夹
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#1890ff' }}>
                            {testFolderSummary.differentMonths?.length || 0} 个月份
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            2023年: 3个月 | 2024年: 5个月
                          </div>
                        </Col>
                        
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            📁 嵌套目录结构
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#52c41a' }}>
                            3层深度
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            nested/deep/2023-09-family
                          </div>
                        </Col>
                        
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            🔄 重复文件
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#faad14' }}>
                            {testFolderSummary.duplicates?.count || 0} 个文件
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            相同内容，不同文件名/位置
                          </div>
                        </Col>
                        
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            🚫 非图片文件
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#722ed1' }}>
                            {testFolderSummary.nonImageFiles?.count || 0} 个文件
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            .txt, .json, .md (不会被扫描)
                          </div>
                        </Col>
                        
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            📂 空文件夹
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#13c2c2' }}>
                            {testFolderSummary.emptyFolders?.count || 0} 个文件夹
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            分布在不同层级
                          </div>
                        </Col>
                        
                        <Col xs={24} sm={12}>
                          <div style={{ fontSize: 12, color: '#8c8c8c', marginBottom: 4 }}>
                            💔 损坏图片
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: '#ff4d4f' }}>
                            {testFolderSummary.corruptedImages?.count || 0} 个文件
                          </div>
                          <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 4 }}>
                            截断、无效头、零字节等
                          </div>
                        </Col>
                      </Row>
                    )}
                    
                    <Divider style={{ margin: '12px 0' }} />
                    
                    <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                      <InfoCircleOutlined style={{ marginRight: 4 }} />
                      点击"开始扫描"测试递归扫描功能，扫描后可查看分组和重复检测
                    </div>
                  </Card>
                )}
              </div>

              {(isScanning || isProcessing) && (
                <div className="progress-section">
                  <div className="section-title">
                    <ReloadOutlined spin /> 处理进度
                  </div>
                  
                  {isScanning && (
                    <>
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 8, fontSize: 14, color: '#595959' }}>
                          扫描文件中...
                          {scanTotal > 0 && ` (已发现 ${scanTotal} 个文件)`}
                        </div>
                        {scanFile && (
                          <div className="progress-text">当前：{scanFile}</div>
                        )}
                      </div>
                      
                      {readTotal > 0 && (
                        <div>
                          <div style={{ marginBottom: 8, fontSize: 14, color: '#595959' }}>
                            读取图片信息... ({readProgress}/{readTotal})
                          </div>
                          <Progress
                            percent={Math.round((readProgress / readTotal) * 100)}
                            status="active"
                          />
                        </div>
                      )}
                    </>
                  )}
                  
                  {isProcessing && (
                    <div>
                      <div style={{ marginBottom: 8, fontSize: 14, color: '#595959' }}>
                        正在整理图片...
                      </div>
                      <Spin tip="请稍候..." />
                    </div>
                  )}
                </div>
              )}

              {images.length > 0 && (
                <div>
                  <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card size="small" style={{ background: '#e6f7ff', borderColor: '#91d5ff' }}>
                        <Statistic
                          title="总扫描图片"
                          value={images.length}
                          prefix={<FileImageOutlined style={{ color: '#1890ff' }} />}
                          valueStyle={{ color: '#1890ff' }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card size="small" style={{ background: '#f6ffed', borderColor: '#b7eb8f' }}>
                        <Statistic
                          title="有效图片"
                          value={validImages.length}
                          prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />}
                          valueStyle={{ color: '#52c41a' }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card size="small" style={{ background: '#fff2f0', borderColor: '#ffa39e' }}>
                        <Statistic
                          title="读取失败"
                          value={errorImages.length}
                          prefix={<CloseCircleOutlined style={{ color: '#ff4d4f' }} />}
                          valueStyle={{ color: '#ff4d4f' }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card size="small" style={{ background: '#fffbe6', borderColor: '#ffe58f' }}>
                        <Statistic
                          title="重复图片"
                          value={duplicates.length}
                          prefix={<WarningOutlined style={{ color: '#faad14' }} />}
                          valueStyle={{ color: '#faad14' }}
                        />
                      </Card>
                    </Col>
                  </Row>
                  
                  <Card size="small" style={{ marginBottom: 16 }}>
                    <div className="section-title" style={{ marginBottom: 12 }}>
                      <InfoCircleOutlined /> 扫描详情
                    </div>
                    <Row gutter={[16, 12]}>
                      <Col xs={24} sm={12}>
                        <div style={{ fontSize: 13, color: '#595959' }}>
                          <strong>📅 日期分组数：</strong>
                          <Tag color="blue">{sortedGroups.length} 个</Tag>
                        </div>
                        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                          {sortedGroups.slice(0, 5).map((g, i) => (
                            <span key={g}>
                              {i > 0 && ', '}
                              {g} ({groupedImages[g].length}张)
                            </span>
                          ))}
                          {sortedGroups.length > 5 && `...还有 ${sortedGroups.length - 5} 个`}
                        </div>
                      </Col>
                      <Col xs={24} sm={12}>
                        <div style={{ fontSize: 13, color: '#595959' }}>
                          <strong>🔍 递归扫描：</strong>
                          <Tag color="green">已启用</Tag>
                        </div>
                        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                          所有子文件夹中的图片都已被扫描
                        </div>
                      </Col>
                    </Row>
                    
                    {duplicates.length > 0 && (
                      <>
                        <Divider style={{ margin: '12px 0' }} />
                        <div style={{ fontSize: 13, color: '#faad14', fontWeight: 500 }}>
                          <WarningOutlined style={{ marginRight: 4 }} />
                          检测到 {duplicates.length} 个重复文件（整理时会自动跳过）
                        </div>
                        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                          这些文件内容相同，整理时只会保留一份
                        </div>
                      </>
                    )}
                    
                    {errorImages.length > 0 && (
                      <>
                        <Divider style={{ margin: '12px 0' }} />
                        <div style={{ fontSize: 13, color: '#ff4d4f', fontWeight: 500 }}>
                          <CloseCircleOutlined style={{ marginRight: 4 }} />
                          发现 {errorImages.length} 个无法读取的文件
                        </div>
                        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                          可能是损坏的图片或格式不支持，整理时会标记为失败
                        </div>
                      </>
                    )}
                  </Card>

                  <Collapse
                    defaultActiveKey={[sortedGroups[0]]}
                    ghost
                  >
                    {sortedGroups.map((group) => (
                      <Panel
                        key={group}
                        header={
                          <span>
                            {group}
                            <span className="group-count">
                              {groupedImages[group].length} 张
                            </span>
                          </span>
                        }
                        className="group-collapse"
                      >
                        <div className="images-grid">
                          {groupedImages[group].map((image) => {
                            const isDuplicate = duplicatePaths.has(image.path)
                            const hasError = !!image.error
                            
                            return (
                              <div
                                key={image.path}
                                className={`image-item ${hasError ? 'error' : ''}`}
                              >
                                <div className="image-preview">
                                  {hasError ? (
                                    <div className="error-badge">损坏</div>
                                  ) : isDuplicate ? (
                                    <div className="duplicate-badge">重复</div>
                                  ) : null}
                                  <div className="icon-placeholder">
                                    <FileImageOutlined />
                                  </div>
                                </div>
                                <div className="image-info">
                                  <div className="image-name" title={image.name}>
                                    {image.name}
                                  </div>
                                  <div className="image-meta">
                                    <div className="image-meta-row">
                                      <span>{formatFileSize(image.size)}</span>
                                      {image.exifDate && (
                                        <Tag color="blue">EXIF</Tag>
                                      )}
                                    </div>
                                    {dateField === 'exif' && image.exifDate ? (
                                      <div style={{ fontSize: 11, color: '#8c8c8c' }}>
                                        拍摄：{format(new Date(image.exifDate), 'yyyy-MM-dd')}
                                      </div>
                                    ) : image.modifiedDate ? (
                                      <div style={{ fontSize: 11, color: '#8c8c8c' }}>
                                        修改：{format(new Date(image.modifiedDate), 'yyyy-MM-dd')}
                                      </div>
                                    ) : null}
                                    {hasError && (
                                      <div style={{ fontSize: 11, color: '#ff4d4f', marginTop: 4 }}>
                                        错误：{image.error}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </Panel>
                    ))}
                  </Collapse>
                </div>
              )}

              {images.length === 0 && !isScanning && (
                <div className="empty-state">
                  <PictureOutlined />
                  <h3>暂无图片</h3>
                  <p>选择一个文件夹并点击"开始扫描"来查找图片</p>
                </div>
              )}
            </Card>
          </TabPane>

          <TabPane
            tab={
              <span>
                <HistoryOutlined /> 处理记录
              </span>
            }
            key="history"
          >
            <Card
              extra={
                records.length > 0 && (
                  <Popconfirm
                    title="确定要清除所有历史记录吗？"
                    onConfirm={handleClearRecords}
                    okText="确定"
                    cancelText="取消"
                  >
                    <Button
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                    >
                      清除记录
                    </Button>
                  </Popconfirm>
                )
              }
            >
              {records.length === 0 ? (
                <div className="empty-state">
                  <HistoryOutlined />
                  <h3>暂无处理记录</h3>
                  <p>整理图片后，记录将保存在这里</p>
                </div>
              ) : (
                <Tabs defaultActiveKey="completed">
                  <TabPane
                    tab={`完成 (${groupedRecords.completed.length})`}
                    key="completed"
                  >
                    <List
                      className="records-list"
                      dataSource={groupedRecords.completed}
                      renderItem={(record) => (
                        <List.Item>
                          <div style={{ width: '100%' }}>
                            <div className="record-header">
                              <CheckCircleOutlined
                                style={{ color: '#52c41a', fontSize: 16 }}
                              />
                              <span className="record-name">{record.name}</span>
                              <Tag color="success">已完成</Tag>
                              <span className="record-time">
                                {format(new Date(record.timestamp), 'yyyy-MM-dd HH:mm')}
                              </span>
                            </div>
                            {record.targetPath && (
                              <div className="record-path">目标: {record.targetPath}</div>
                            )}
                            {record.targetDir && (
                              <Button
                                type="link"
                                size="small"
                                onClick={() => handleOpenDirectory(record.targetDir!)}
                                style={{ padding: 0, height: 'auto' }}
                              >
                                <FolderOpenOutlined /> 打开所在文件夹
                              </Button>
                            )}
                          </div>
                        </List.Item>
                      )}
                      locale={{ emptyText: '暂无完成记录' }}
                    />
                  </TabPane>

                  <TabPane
                    tab={`失败 (${groupedRecords.failed.length})`}
                    key="failed"
                  >
                    <List
                      className="records-list"
                      dataSource={groupedRecords.failed}
                      renderItem={(record) => (
                        <List.Item>
                          <div style={{ width: '100%' }}>
                            <div className="record-header">
                              <CloseCircleOutlined
                                style={{ color: '#ff4d4f', fontSize: 16 }}
                              />
                              <span className="record-name">{record.name}</span>
                              <Tag color="error">失败</Tag>
                              <span className="record-time">
                                {format(new Date(record.timestamp), 'yyyy-MM-dd HH:mm')}
                              </span>
                            </div>
                            <div className="record-path">源文件: {record.originalPath}</div>
                            {record.error && (
                              <div className="record-error">
                                <ExclamationCircleOutlined
                                  style={{ marginRight: 4 }}
                                />
                                {record.error}
                              </div>
                            )}
                          </div>
                        </List.Item>
                      )}
                      locale={{ emptyText: '暂无失败记录' }}
                    />
                  </TabPane>

                  <TabPane
                    tab={`跳过 (${groupedRecords.skipped.length})`}
                    key="skipped"
                  >
                    <List
                      className="records-list"
                      dataSource={groupedRecords.skipped}
                      renderItem={(record) => (
                        <List.Item>
                          <div style={{ width: '100%' }}>
                            <div className="record-header">
                              <WarningOutlined
                                style={{ color: '#faad14', fontSize: 16 }}
                              />
                              <span className="record-name">{record.name}</span>
                              <Tag color="warning">已跳过</Tag>
                              <span className="record-time">
                                {format(new Date(record.timestamp), 'yyyy-MM-dd HH:mm')}
                              </span>
                            </div>
                            <div className="record-path">源文件: {record.originalPath}</div>
                            {record.reason && (
                              <div style={{ fontSize: 12, color: '#faad14', marginTop: 4 }}>
                                原因: {record.reason}
                              </div>
                            )}
                          </div>
                        </List.Item>
                      )}
                      locale={{ emptyText: '暂无跳过记录' }}
                    />
                  </TabPane>
                </Tabs>
              )}
            </Card>
          </TabPane>
        </Tabs>
      </Content>

      <Modal
        title="处理结果"
        open={showResultModal}
        onCancel={() => setShowResultModal(false)}
        footer={[
          <Button
            key="open"
            onClick={() => {
              handleOpenDirectory(outputDir)
            }}
          >
            打开输出目录
          </Button>,
          <Button key="close" type="primary" onClick={() => setShowResultModal(false)}>
            关闭
          </Button>,
        ]}
        className="result-modal"
        width={560}
      >
        {lastResult && (
          <div>
            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={6}>
                <Card size="small" className="stat-card completed">
                  <Statistic
                    title="完成"
                    value={lastResult.completed}
                    valueStyle={{ color: '#52c41a' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="stat-card failed">
                  <Statistic
                    title="失败"
                    value={lastResult.failed}
                    valueStyle={{ color: '#ff4d4f' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="stat-card skipped">
                  <Statistic
                    title="跳过"
                    value={lastResult.skipped}
                    valueStyle={{ color: '#faad14' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card size="small" className="stat-card pending">
                  <Statistic
                    title="总计"
                    value={lastResult.completed + lastResult.failed + lastResult.skipped}
                    valueStyle={{ color: '#1890ff' }}
                  />
                </Card>
              </Col>
            </Row>

            {lastResult.failed > 0 && (
              <div>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: '#ff4d4f',
                    marginBottom: 12,
                  }}
                >
                  <CloseCircleOutlined style={{ marginRight: 8 }} />
                  失败的文件 ({lastResult.failed} 个)
                </div>
                {lastResult.records
                  .filter((r) => r.status === 'failed')
                  .slice(0, 10)
                  .map((record, index) => (
                    <div key={index} className="result-item">
                      <span className="name">{record.name}</span>
                      <Tag color="error">
                        {record.error?.length > 20
                          ? record.error.slice(0, 20) + '...'
                          : record.error || '失败'}
                      </Tag>
                    </div>
                  ))}
                {lastResult.records.filter((r) => r.status === 'failed').length > 10 && (
                  <div
                    style={{
                      textAlign: 'center',
                      color: '#8c8c8c',
                      fontSize: 12,
                      marginTop: 8,
                    }}
                  >
                    还有 {lastResult.records.filter((r) => r.status === 'failed').length - 10} 个失败的文件
                  </div>
                )}
              </div>
            )}

            {lastResult.skipped > 0 && (
              <div style={{ marginTop: 24 }}>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: '#faad14',
                    marginBottom: 12,
                  }}
                >
                  <WarningOutlined style={{ marginRight: 8 }} />
                  跳过的文件 ({lastResult.skipped} 个)
                </div>
                {lastResult.records
                  .filter((r) => r.status === 'skipped')
                  .slice(0, 5)
                  .map((record, index) => (
                    <div key={index} className="result-item">
                      <span className="name">{record.name}</span>
                      <Tag color="warning">{record.reason || '已跳过'}</Tag>
                    </div>
                  ))}
                {lastResult.records.filter((r) => r.status === 'skipped').length > 5 && (
                  <div
                    style={{
                      textAlign: 'center',
                      color: '#8c8c8c',
                      fontSize: 12,
                      marginTop: 8,
                    }}
                  >
                    还有 {lastResult.records.filter((r) => r.status === 'skipped').length - 5} 个跳过的文件
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </Layout>
  )
}

export default App
